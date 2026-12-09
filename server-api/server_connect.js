/*
Purpose: Runs the Express API: serves bathroom data and published reviews, accepts verified student reviews (held until an admin approves them), verifies admin logins, and gives admins the Sudo Mode tools: the table list, review inspection, and the Data Manager / Inspector routes that add, edit, delete and view rows of any table (accept, or reject with an email to the reviewer through Gmail; rejected reviews are hidden, not deleted).
Dependencies:
         JSX: NULL
         JS: password_manager.js, admin_data_routes.js
*/
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createPublicKey, randomBytes, verify as cryptoVerify } from "node:crypto";
import express from "express";
import cors from "cors";
import mysql from "mysql2/promise";
import nodemailer from "nodemailer";
import { verifyPassword, DUMMY_HASH } from "./password_manager.js";
import { esc, loadTable, registerAdminDataRoutes, UPLOAD_DIR } from "./admin_data_routes.js";

dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });

const pool = mysql.createPool({
    host: process.env.DB_HOST ?? "localhost",
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
});

const BUILDINGS = new Set(["LB", "AF", "MR", "CHURCH", "JB", "ES", "FO", "EO", "SM", "PE", "RH"]);
const ALLOWED_EMAIL_DOMAIN = "usc.edu.ph";
const GOOGLE_CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const MAX_COMMENT_LENGTH = 150;

const app = express();
app.use(cors({ origin: process.env.CORS_ORIGIN ?? "http://localhost:5173" }));
app.use(express.json());

/*
Purpose: Checks that an email belongs to an official University of San Carlos account (@usc.edu.ph).
Parameters:
       email: email address string to validate
Return value:
       type: boolean
       description: true only when the email has one "@", a non-empty local part, and exact usc.edu.ph domain
*/
function isCarolinianEmail(email) {
    if (typeof email !== "string") return false;
    const parts = email.trim().toLowerCase().split("@");
    return parts.length === 2 && parts[0].length > 0 && parts[1] === ALLOWED_EMAIL_DOMAIN;
}

let cachedGoogleJwks = { keys: [], expiresAt: 0 };

/*
Purpose: Loads Google's public JSON Web Keys used to verify Google ID token signatures, caching them until expiry.
Parameters:
       forceRefresh: true to bypass cache when Google rotates keys
Return value:
       type: Promise<Object[]>
       description: list of Google RSA JWK objects
*/
async function getGoogleJwks(forceRefresh = false) {
    if (!forceRefresh && cachedGoogleJwks.keys.length > 0 && Date.now() < cachedGoogleJwks.expiresAt) {
        return cachedGoogleJwks.keys;
    }
    const res = await fetch(GOOGLE_CERTS_URL);
    if (!res.ok) throw new Error(`Failed to fetch Google certs (HTTP ${res.status})`);

    const cacheControl = res.headers.get("cache-control") ?? "";
    const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
    const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 60 * 60 * 1000;

    const data = await res.json();
    const keys = Array.isArray(data?.keys) ? data.keys : [];
    cachedGoogleJwks = { keys, expiresAt: Date.now() + ttlMs };
    return keys;
}

/*
Purpose: Cryptographically verifies a Google ID token and ensures it belongs to a verified @usc.edu.ph account.
Parameters:
       token: raw JWT bearer token from the Authorization header
Return value:
       type: Promise<{ ok: true, email: string, name: string } | { ok: false, status: number, error: string }>
       description: verified Carolinian user identity, or an HTTP status and error message when rejected
*/
async function verifyGoogleToken(token) {
    const clientId = process.env.VITE_GOOGLE_CLIENT_ID?.trim();
    if (!clientId) {
        return { ok: false, status: 503, error: "Google sign-in is not configured on the server." };
    }
    if (typeof token !== "string" || !token.trim()) {
        return { ok: false, status: 401, error: "Sign in with your @usc.edu.ph Google account to submit a review." };
    }

    const parts = token.trim().split(".");
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
        return { ok: false, status: 401, error: "Invalid authentication token. Please sign in again." };
    }

    let header;
    let claims;
    try {
        header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
        claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    } catch {
        return { ok: false, status: 401, error: "Invalid authentication token. Please sign in again." };
    }

    if (header?.alg !== "RS256" || typeof header?.kid !== "string" || !header.kid) {
        return { ok: false, status: 401, error: "Invalid authentication token. Please sign in again." };
    }

    const validIssuer = claims?.iss === "https://accounts.google.com" || claims?.iss === "accounts.google.com";
    if (!validIssuer || claims?.aud !== clientId) {
        return { ok: false, status: 401, error: "Invalid authentication token. Please sign in again." };
    }

    if (typeof claims?.exp !== "number" || claims.exp * 1000 <= Date.now()) {
        return { ok: false, status: 401, error: "Your Google sign-in has expired. Please sign in again." };
    }

    let keys = await getGoogleJwks(false);
    let jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) {
        keys = await getGoogleJwks(true);
        jwk = keys.find((k) => k.kid === header.kid);
    }
    if (!jwk) {
        return { ok: false, status: 401, error: "Could not verify Google sign-in key. Please sign in again." };
    }

    let signatureValid = false;
    try {
        const publicKey = createPublicKey({ key: jwk, format: "jwk" });
        signatureValid = cryptoVerify(
            "RSA-SHA256",
            Buffer.from(`${parts[0]}.${parts[1]}`),
            publicKey,
            Buffer.from(parts[2], "base64url")
        );
    } catch {
        signatureValid = false;
    }

    if (!signatureValid) {
        return { ok: false, status: 401, error: "Invalid authentication signature. Please sign in again." };
    }

    if (claims.email_verified !== true || !isCarolinianEmail(claims.email)) {
        return { ok: false, status: 403, error: "Only verified @usc.edu.ph Google accounts can submit reviews." };
    }

    return {
        ok: true,
        email: claims.email.trim().toLowerCase(),
        name: typeof claims.name === "string" ? claims.name.trim() : "",
    };
}

/*
Purpose: Handles GET /api/bathrooms/:table by returning every bathroom row for a building.
Parameters:
       req: Express request; req.params.table is the building code
       res: Express response used to send the JSON rows or an error
Return value:
       type: Promise<void>
       description: sends JSON with 200 on success, 404 for an unknown building, or 500 on a database error
*/

app.get("/api/bathrooms/:table", async (req, res) => {
    const building = req.params.table.toUpperCase();

    if (!BUILDINGS.has(building)) {
        return res.status(404).json({ error: "Unknown building" });
    }

    try {
        const [rows] = await pool.execute(
            `SELECT
                b.id,
                b.room_code,
                b.unit,
                COALESCE(
                    (
                        SELECT ROUND(AVG(r.rating), 1)
                        FROM reviews r
                        WHERE r.bathroom_id = b.id AND r.status = 'accepted' AND r.is_visible = 1
                    ),
                    b.rating
                ) AS rating,
                (
                    SELECT COUNT(*)
                    FROM reviews r
                    WHERE r.bathroom_id = b.id AND r.status = 'accepted' AND r.is_visible = 1
                ) AS review_count,
                b.img1,
                b.img2,
                b.img3
            FROM bathrooms b
            WHERE b.building = ? AND b.is_visible = 1
            ORDER BY b.room_code, b.unit`,
            [building]
        );

        return res.json(rows);
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Database error" });
    }
});


/*
Purpose: Handles GET /api/reviews by returning published (accepted and visible) reviews joined with their bathroom, optionally for one building.
Parameters:
       req: Express request; optional query ?building=CODE and ?limit=N (default 500, max 2000)
       res: Express response used to send the JSON rows or an error
Return value:
       type: Promise<void>
       description: sends a JSON array with 200, 404 for an unknown building, or 500 on a database error
*/
app.get("/api/reviews", async (req, res) => {
    const building = typeof req.query.building === "string" ? req.query.building.trim().toUpperCase() : "";
    if (building && !BUILDINGS.has(building)) {
        return res.status(404).json({ error: "Unknown building" });
    }

    const requestedLimit = Number.parseInt(String(req.query.limit ?? ""), 10);
    const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 2000) : 500;

    try {
        const [rows] = await pool.execute(
            `SELECT
                r.id,
                r.bathroom_id,
                r.user_email,
                r.rating,
                r.\`COMMENT\` AS comment,
                r.created_at,
                b.building,
                b.room_code,
                b.unit
            FROM reviews r
            JOIN bathrooms b ON b.id = r.bathroom_id
            WHERE r.status = 'accepted' AND r.is_visible = 1 AND b.is_visible = 1${building ? " AND b.building = ?" : ""}
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT ${limit}`,
            building ? [building] : []
        );

        return res.json(rows);
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Database error" });
    }
});

/*
Purpose: Handles POST /api/reviews by verifying USC Google sign-in (or a signed-in admin session, which needs no Google account), checking building-unit relationships, and saving the review as pending until an admin accepts it (or bringing back the student's hidden review for that unit as pending). A review written by an admin is published straight away, since admins are the ones who approve reviews.
Parameters:
       req: Express request with Bearer token and { building, bathroomId, room_code, unit, rating, comment }
       res: Express response used to send the saved review or an error
Return value:
       type: Promise<void>
       description: sends 201 on success, or 400, 401, 403, 409, 500, 503 with an error message
*/
app.post("/api/reviews", async (req, res) => {
    const authHeader = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    const token = bearerMatch ? bearerMatch[1].trim() : "";

    // A signed-in admin does not need Google: their admin session token identifies them.
    const adminSession = adminSessions.get(token);
    const isAdmin = Boolean(adminSession && adminSession.expiresAt > Date.now());

    let authResult;
    if (isAdmin) {
        authResult = { ok: true, email: adminSession.email };
    } else {
        try {
            authResult = await verifyGoogleToken(token);
        } catch (err) {
            console.error(err);
            return res.status(503).json({ error: "Could not verify Google sign-in right now. Please try again." });
        }
        if (!authResult.ok) {
            return res.status(authResult.status).json({ error: authResult.error });
        }
    }
    const reviewStatus = isAdmin ? "accepted" : "pending";

    const building = typeof req.body?.building === "string" ? req.body.building.trim().toUpperCase() : "";
    if (!building || !BUILDINGS.has(building)) {
        return res.status(400).json({ error: "Please select a valid campus building." });
    }

    const bathroomId = Number(req.body?.bathroomId);
    const roomCode = typeof req.body?.room_code === "string" ? req.body.room_code.trim() : "";
    const unitName = typeof req.body?.unit === "string" ? req.body.unit.trim() : "";

    const hasValidId = Number.isInteger(bathroomId) && bathroomId > 0;
    if (!hasValidId && (!roomCode || !unitName)) {
        return res.status(400).json({ error: "Please select a valid comfort room unit." });
    }

    const rating = Number(req.body?.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).json({ error: "Please select a Rubi rating between 1 and 5." });
    }

    const comment = typeof req.body?.comment === "string" ? req.body.comment.trim() : "";
    if (!comment) {
        return res.status(400).json({ error: "Please write a short review message." });
    }
    if (comment.length > MAX_COMMENT_LENGTH) {
        return res.status(400).json({ error: `Review message must be ${MAX_COMMENT_LENGTH} characters or fewer.` });
    }

    try {
        let bathroomRows;
        if (hasValidId) {
            [bathroomRows] = await pool.execute(
                "SELECT id, building, room_code, unit FROM bathrooms WHERE id = ? AND building = ? AND is_visible = 1 LIMIT 1",
                [bathroomId, building]
            );
        } else {
            [bathroomRows] = await pool.execute(
                "SELECT id, building, room_code, unit FROM bathrooms WHERE building = ? AND room_code = ? AND unit = ? AND is_visible = 1 LIMIT 1",
                [building, roomCode, unitName]
            );
        }

        const bathroom = bathroomRows[0];
        if (!bathroom) {
            return res.status(400).json({
                error: "The selected comfort room unit does not belong to the selected building.",
            });
        }
        if ((roomCode && bathroom.room_code !== roomCode) || (unitName && bathroom.unit !== unitName)) {
            return res.status(400).json({
                error: "The selected comfort room unit does not match the building record.",
            });
        }

        let reviewId;
        try {
            const [insertResult] = await pool.execute(
                "INSERT INTO reviews (bathroom_id, user_email, rating, `COMMENT`, status) VALUES (?, ?, ?, ?, ?)",
                [bathroom.id, authResult.email, rating, comment, reviewStatus]
            );
            reviewId = insertResult.insertId;
        } catch (err) {
            if (err?.code !== "ER_DUP_ENTRY") throw err;

            // This student already has a review for this unit. If an admin hid it (rejected it),
            // they may submit again: the hidden row is reused and goes back to pending.
            const [revived] = await pool.execute(
                "UPDATE reviews SET rating = ?, `COMMENT` = ?, status = ?, is_visible = 1, created_at = CURRENT_TIMESTAMP WHERE bathroom_id = ? AND user_email = ? AND is_visible = 0",
                [rating, comment, reviewStatus, bathroom.id, authResult.email]
            );
            if (revived.affectedRows === 0) throw err; // a real duplicate: handled below as 409

            const [[row]] = await pool.execute(
                "SELECT id FROM reviews WHERE bathroom_id = ? AND user_email = ? LIMIT 1",
                [bathroom.id, authResult.email]
            );
            reviewId = row.id;
        }

        return res.status(201).json({
            ok: true,
            review: {
                id: reviewId,
                bathroom_id: bathroom.id,
                building: bathroom.building,
                room_code: bathroom.room_code,
                unit: bathroom.unit,
                user_email: authResult.email,
                rating,
                comment,
                status: reviewStatus,
            },
        });
    } catch (err) {
        if (err?.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                error: "You have already submitted a review for this comfort room unit.",
            });
        }
        console.error(err);
        return res.status(500).json({ error: "Database error" });
    }
});

const fails = new Map();
const MAX_FAILS = 5, WINDOW_MS = 10 * 60 * 1000;

/*
Purpose: Checks whether a login key (IP + email) has used up its failed attempts, to slow down password guessing.
Parameters:
       key: the "ip|email" string identifying the login attempts
Return value:
       type: boolean
       description: true when the key has reached the maximum failed tries within the time window
*/
const throttled = (key) => {
    const f = fails.get(key);
    if (!f || Date.now() - f.since > WINDOW_MS) { fails.delete(key); return false; }
    return f.count >= MAX_FAILS;
};
/*
Purpose: Records one failed login attempt for a key, starting a new time window when the old one has expired.
Parameters:
       key: the "ip|email" string identifying the login attempts
Return value: NULL
       type: NULL
       description: NULL
*/
const noteFail = (key) => {
    const f = fails.get(key);
    if (!f || Date.now() - f.since > WINDOW_MS) fails.set(key, { count: 1, since: Date.now() });
    else f.count++;
};

/*
Purpose: Handles POST /api/admin/login by checking the admin's credentials.
Parameters:
       req: Express request; req.body holds email and password
       res: Express response used to send the result
Return value:
       type: Promise<void>
       description: sends { ok: true, email, token } on success, or 400, 401, 429 or 500 with an error message
*/
app.post("/api/admin/login", async (req, res) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!email || !password || email.length > 255 || password.length > 200) {
        return res.status(400).json({ error: "Enter your email and password." });
    }

    const key = `${req.ip}|${email}`;
    if (throttled(key)) return res.status(429).json({ error: "Too many attempts. Try again in a few minutes." });

    try {
        const [rows] = await pool.execute("SELECT email, password_hash FROM admins WHERE email = ? AND is_visible = 1 LIMIT 1", [email]);
        const admin = rows[0];
        const valid = verifyPassword(password, admin?.password_hash ?? DUMMY_HASH) && Boolean(admin);
        if (!valid) {
            noteFail(key);
            return res.status(401).json({ error: "Incorrect email or password." });
        }
        fails.delete(key);
        res.json({ ok: true, email: admin.email, token: createAdminSession(admin.email) });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Database error" });
    }
});

const ADMIN_SESSION_MS = 8 * 60 * 60 * 1000;
const adminSessions = new Map();

/*
Purpose: Starts a server-side admin session after a successful login, so admin-only routes can tell real admins from everyone else.
Parameters:
       email: the signed-in admin's email address
Return value:
       type: string
       description: a random session token the browser sends back as a Bearer token; it expires after 8 hours or when the server restarts
*/
function createAdminSession(email) {
    const now = Date.now();
    for (const [token, session] of adminSessions) {
        if (session.expiresAt <= now) adminSessions.delete(token);
    }
    const token = randomBytes(32).toString("hex");
    adminSessions.set(token, { email, expiresAt: now + ADMIN_SESSION_MS });
    return token;
}

/*
Purpose: Express middleware that lets a request through only when it carries a valid admin session token.
Parameters:
       req: Express request; the token comes from the Authorization: Bearer header
       res: Express response used to send the 401 error
       next: Express callback that passes the request on to the route
Return value:
       type: void
       description: calls next() for admins; otherwise sends 401 with an error message
*/
function requireAdmin(req, res, next) {
    const authHeader = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    const token = bearerMatch ? bearerMatch[1].trim() : "";
    const session = adminSessions.get(token);

    if (!session || session.expiresAt <= Date.now()) {
        adminSessions.delete(token);
        return res.status(401).json({ error: "Admin sign-in required." });
    }
    req.admin = { email: session.email };
    next();
}

const MAX_REASONS = 10;
const MAX_REASON_LENGTH = 100;
const MAX_NOTE_LENGTH = 500;
let mailTransport = null;

/*
Purpose: Opens (once) the Gmail connection used to email reviewers, using GMAIL_USER and GMAIL_APP_PASSWORD from .env.
Parameters: NULL
Return value:
       type: { transport: Object, user: string }
       description: the nodemailer transport and the Gmail address it sends from; throws an error with code MAIL_NOT_CONFIGURED when the .env values are blank
*/
function getMailTransport() {
    const user = process.env.GMAIL_USER?.trim();
    const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "");
    if (!user || !pass) {
        const err = new Error("Email is not configured on the server.");
        err.code = "MAIL_NOT_CONFIGURED";
        throw err;
    }
    mailTransport ??= nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
    return { transport: mailTransport, user };
}

/*
Purpose: Emails a reviewer through Gmail that their review was not published, and why.
Parameters:
       review: the review row { user_email, rating, comment, building, room_code, unit }
       reasons: list of reason strings picked by the admin
       note: optional extra message from the admin (may be an empty string)
Return value:
       type: Promise<void>
       description: resolves when Gmail accepted the email; rejects when the email could not be sent
*/
async function sendRejectionEmail(review, reasons, note) {
    const { transport, user } = getMailTransport();

    const lines = [
        "Hi,",
        "",
        "Thank you for taking the time to review a comfort room on CarolinDump.",
        `Unfortunately, an admin could not publish your review of ${review.room_code} — ${review.unit} (${review.building}).`,
        "",
        "Your review:",
        `Rating: ${review.rating}/5`,
        review.comment ? `"${review.comment}"` : "(no written comment)",
        "",
    ];
    if (reasons.length > 0) {
        lines.push("Reason:", ...reasons.map((reason) => `- ${reason}`), "");
    }
    if (note) {
        lines.push("Note from the admin:", note, "");
    }
    lines.push(
        "You are welcome to submit a new review that addresses the points above.",
        "",
        "CarolinDump"
    );

    await transport.sendMail({
        from: `CarolinDump <${user}>`,
        to: review.user_email,
        subject: "Your CarolinDump review was not published",
        text: lines.join("\n"),
    });
}

/*
Purpose: Handles GET /api/admin/reviews (admins only) by returning every visible review, pending and published, joined with its bathroom. Hidden (rejected) reviews are left out.
Parameters:
       req: Express request; optional query ?limit=N (default 500, max 2000)
       res: Express response used to send the JSON rows or an error
Return value:
       type: Promise<void>
       description: sends a JSON array with 200, 401 for a missing or expired admin session, or 500 on a database error
*/
app.get("/api/admin/reviews", requireAdmin, async (req, res) => {
    const requestedLimit = Number.parseInt(String(req.query.limit ?? ""), 10);
    const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 2000) : 500;

    try {
        const [rows] = await pool.execute(
            `SELECT
                r.id,
                r.bathroom_id,
                r.user_email,
                r.rating,
                r.\`COMMENT\` AS comment,
                r.status,
                r.created_at,
                b.building,
                b.room_code,
                b.unit
            FROM reviews r
            JOIN bathrooms b ON b.id = r.bathroom_id
            WHERE r.is_visible = 1 AND b.is_visible = 1
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT ${limit}`
        );

        return res.json(rows);
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Database error" });
    }
});

/*
Purpose: Handles POST /api/admin/reviews/:id/accept (admins only) by publishing a pending review on the User Reviews page.
Parameters:
       req: Express request; req.params.id is the review id
       res: Express response used to send the result
Return value:
       type: Promise<void>
       description: sends { ok: true } with 200, or 400, 401, 404 or 500 with an error message
*/
app.post("/api/admin/reviews/:id/accept", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: "Invalid review id." });
    }

    try {
        const [rows] = await pool.execute("SELECT id, status FROM reviews WHERE id = ? AND is_visible = 1 LIMIT 1", [id]);
        if (!rows[0]) {
            return res.status(404).json({ error: "That review no longer exists." });
        }
        if (rows[0].status !== "accepted") {
            await pool.execute("UPDATE reviews SET status = 'accepted' WHERE id = ?", [id]);
        }
        return res.json({ ok: true });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Database error" });
    }
});

/*
Purpose: Handles POST /api/admin/reviews/:id/reject (admins only) by emailing the reviewer the reasons, then hiding the review (is_visible = 0) so it is never shown. The row stays in the database, and the review is only hidden once the email was sent.
Parameters:
       req: Express request; req.params.id is the review id and req.body holds { reasons: string[], note?: string }
       res: Express response used to send the result
Return value:
       type: Promise<void>
       description: sends { ok: true } with 200, or 400, 401, 404, 500, 502, 503 with an error message
*/
app.post("/api/admin/reviews/:id/reject", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: "Invalid review id." });
    }

    const rawReasons = Array.isArray(req.body?.reasons) ? req.body.reasons : [];
    const reasons = rawReasons
        .filter((reason) => typeof reason === "string")
        .map((reason) => reason.trim())
        .filter(Boolean);
    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";

    if (reasons.length === 0 && !note) {
        return res.status(400).json({ error: "Choose at least one reason or write a note." });
    }
    if (reasons.length > MAX_REASONS || reasons.some((reason) => reason.length > MAX_REASON_LENGTH)) {
        return res.status(400).json({ error: "Too many reasons, or a reason is too long." });
    }
    if (note.length > MAX_NOTE_LENGTH) {
        return res.status(400).json({ error: `The note must be ${MAX_NOTE_LENGTH} characters or fewer.` });
    }

    try {
        const [rows] = await pool.execute(
            `SELECT r.id, r.user_email, r.rating, r.\`COMMENT\` AS comment, b.building, b.room_code, b.unit
            FROM reviews r
            JOIN bathrooms b ON b.id = r.bathroom_id
            WHERE r.id = ? AND r.is_visible = 1
            LIMIT 1`,
            [id]
        );
        const review = rows[0];
        if (!review) {
            return res.status(404).json({ error: "That review no longer exists." });
        }

        try {
            await sendRejectionEmail(review, reasons, note);
        } catch (err) {
            if (err?.code === "MAIL_NOT_CONFIGURED") {
                return res.status(503).json({
                    error: "Email is not set up on the server (GMAIL_USER / GMAIL_APP_PASSWORD in .env). The review was not rejected.",
                });
            }
            console.error(err);
            return res.status(502).json({ error: "Could not send the email to the reviewer. The review was not rejected." });
        }

        await pool.execute("UPDATE reviews SET is_visible = 0 WHERE id = ?", [id]);
        return res.json({ ok: true });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Database error" });
    }
});

/*
Purpose: Handles GET /api/admin/tables (admins only) by listing every table in the database with its row count, for the Sudo Mode page.
Parameters:
       req: Express request
       res: Express response used to send the JSON rows or an error
Return value:
       type: Promise<void>
       description: sends a JSON array of { name, row_count } sorted by name with 200, 401 for a missing or expired admin session, or 500 on a database error
*/
app.get("/api/admin/tables", requireAdmin, async (req, res) => {
    try {
        const [tableRows] = await pool.query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'");
        const names = tableRows.map((row) => String(Object.values(row)[0])).sort((a, b) => a.localeCompare(b));

        const tables = await Promise.all(names.map(async (name) => {
            // Table names come from the database itself, but are still escaped as identifiers.
            // Rows marked as deleted are not counted (the Data Manager and Inspector never list them).
            const table = await loadTable(pool, name);
            const live = table?.softDelete ? ` WHERE ${esc(table.softDelete.column)} = ?` : "";
            const [[{ n }]] = await pool.query(`SELECT COUNT(*) AS n FROM ${esc(name)}${live}`, table?.softDelete ? [table.softDelete.alive] : []);
            return { name, row_count: Number(n) };
        }));

        return res.json(tables);
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Database error" });
    }
});

// Data Manager and Inspector: generic routes that work on any table (see admin_data_routes.js).
registerAdminDataRoutes(app, { pool, requireAdmin });

// Pictures uploaded through the Data Manager (never executed or sniffed as another type).
app.use("/uploads", express.static(UPLOAD_DIR, { fallthrough: false, index: false, setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff") }));

const port = Number(process.env.PORT ?? 3001);
const dist = fileURLToPath(new URL("../dist", import.meta.url));
app.use(express.static(dist));
app.get("/{*splat}", (req, res) => res.sendFile(path.join(dist, "index.html")));


/*
Purpose: Startup callback that runs once the server is listening: logs the address and checks that the database connection works.
Parameters: NULL
Return value:
       type: Promise<void>
       description: resolves after the connection check has been logged
*/
app.listen(port, async () => {
    console.log(`API listening on http://localhost:${port}`);
    if (!process.env.DB_USER || !process.env.DB_PASSWORD) {
        console.warn("DB_USER or DB_PASSWORD is empty in .env. Fill them in and restart.");
        return;
    }
    try {
        await pool.query("SELECT 1");
        console.log("Database connection OK");
    } catch (err) {
        console.error("Database connection FAILED:", err.code, err.message);
    }
});