/*
Purpose: The admin-only API behind the Data Manager and Inspector. It works on ANY table, including tables added to the database later, because it reads each table's columns from the database itself and checks every value against them. Rows are listed, added, edited and deleted; a table's "deleted or not" column (1 or 0) can never be set by hand, and deleting a row in a table that has one only flips it (the row stays in the database).
Dependencies:
         JSX: NULL
         JS: column_rules.js, password_manager.js
*/

import fs from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import { describeTable, checkField, isBlank, isSortableColumn, validateValue } from "./column_rules.js";
import { hashPassword } from "./password_manager.js";

const PAGE_SIZE_MAX = 200;

// Where uploaded pictures are kept (served by server_connect.js at /uploads). It sits outside dist/ and is gitignored, so deploys never touch it.
export const UPLOAD_DIR = fileURLToPath(new URL("../uploads/", import.meta.url));
const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

// The database's own clock, sent as a value that mysql2 writes into the SQL as-is.
const NOW = { toSqlString: () => "CURRENT_TIMESTAMP" };

/*
Purpose: Finds out which picture format a file really is by reading its first bytes, so a renamed .exe or .html is never stored as a picture.
Parameters:
       buf: the uploaded file as a Buffer
Return value:
       type: "png" | "jpg" | "gif" | "webp" | null
       description: the file extension to use, or null when the file is not a supported picture
*/
function sniffImage(buf) {
    if (buf.length > 12 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
    if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
    if (buf.length > 6 && (buf.subarray(0, 6).toString("latin1") === "GIF87a" || buf.subarray(0, 6).toString("latin1") === "GIF89a")) return "gif";
    if (buf.length > 12 && buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
    return null;
}
const MASK = "••••••••";

/*
Purpose: Quotes a table or column name so it is safe inside SQL.
Parameters:
       name: the identifier
Return value:
       type: string
       description: the name wrapped in backticks, with any backtick doubled
*/
export const esc = (name) => "`" + String(name).replaceAll("`", "``") + "`";

/*
Purpose: Makes an error that carries an HTTP status, so a route can stop early with a clear message.
Parameters:
       status: HTTP status code
       message: text shown to the admin
       fields: optional { columnName: message } for errors that belong to one field
Return value:
       type: Error
       description: the error to throw
*/
function httpError(status, message, fields) {
    return Object.assign(new Error(message), { status, fields });
}

/*
Purpose: Reads a whole number from a query string value.
Parameters:
       value: the raw query value
       min: smallest allowed number
       max: largest allowed number
       fallback: number to use when the value is missing or not a whole number
Return value:
       type: number
       description: the number kept inside min and max
*/
function clampInt(value, min, max, fallback) {
    const n = Number.parseInt(String(value ?? ""), 10);
    return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/*
Purpose: Builds the SELECT part for one column so every value reaches the browser as plain JSON (dates and big numbers as text, secrets masked, binary hidden).
Parameters:
       col: the column description
Return value:
       type: string
       description: the SQL expression with the column's own name as its alias
*/
function selectExpr(col) {
    const id = esc(col.name);
    if (col.secret) return `IF(${id} IS NULL, NULL, '${MASK}') AS ${id}`;
    if (col.kind === "binary" || col.kind === "unsupported") return `IF(${id} IS NULL, NULL, '(not shown)') AS ${id}`;
    if (["date", "datetime", "time", "json"].includes(col.kind)) return `CAST(${id} AS CHAR) AS ${id}`;
    if (col.kind === "integer" && col.dataType === "bigint") return `CAST(${id} AS CHAR) AS ${id}`;
    return id;
}

/*
Purpose: Loads one table's description from the database, or nothing when the table does not exist.
Parameters:
       pool: the mysql2 pool
       name: the table name from the URL
Return value:
       type: Promise<{ name, columns, primaryKey, softDelete, editable } | null>
       description: the table description, with the name as the database spells it
*/
export async function loadTable(pool, name) {
    const [tables] = await pool.query(
        "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND TABLE_TYPE = 'BASE TABLE'",
        [String(name)]
    );
    if (!tables[0]) return null;
    const tableName = String(tables[0].name);

    const [columns] = await pool.query(
        `SELECT COLUMN_NAME AS name, DATA_TYPE AS dataType, COLUMN_TYPE AS columnType,
                CHARACTER_MAXIMUM_LENGTH AS charMax, NUMERIC_PRECISION AS prec, NUMERIC_SCALE AS scale,
                IS_NULLABLE AS nullable, COLUMN_KEY AS \`key\`, COLUMN_DEFAULT AS def, EXTRA AS extra
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
        ORDER BY ORDINAL_POSITION`,
        [tableName]
    );
    return { name: tableName, ...describeTable(columns) };
}

/*
Purpose: Builds the WHERE part that picks exactly one row by its primary key.
Parameters:
       table: the table description
       key: { primaryKeyColumn: value, ... } sent by the browser
Return value:
       type: { sql: string, values: any[] }
       description: the WHERE text (without the word WHERE) and its values; throws a 400 when the table has no usable key or the key is incomplete
*/
function keyWhere(table, key) {
    if (!table.editable) throw httpError(400, "This table has no usable primary key, so single rows can't be edited or deleted.");
    if (!key || typeof key !== "object" || Array.isArray(key)) throw httpError(400, "Missing row key.");

    const parts = [];
    const values = [];
    for (const name of table.primaryKey) {
        const value = key[name];
        if (value === null || value === undefined || typeof value === "object") throw httpError(400, `Missing value for key column "${name}".`);
        parts.push(`${esc(name)} = ?`);
        values.push(value);
    }
    return { sql: parts.join(" AND "), values };
}

/*
Purpose: Checks the values for a new row and turns them into the columns and values to insert. Columns the admin may not set are refused; the deleted-or-not column is set by the server.
Parameters:
       table: the table description
       input: { columnName: value } sent by the browser
Return value:
       type: { names: string[], values: any[] }
       description: what to insert; throws a 400 with per-field messages when anything is wrong
*/
function prepareInsert(table, input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw httpError(400, "Send the new row's values.");

    const byName = new Map(table.columns.map((col) => [col.name, col]));
    const fields = {};

    for (const name of Object.keys(input)) {
        const col = byName.get(name);
        if (!col) fields[name] = "Unknown column.";
        else if (col.locked) fields[name] = col.lockReason;
    }

    const names = [];
    const values = [];
    for (const col of table.columns) {
        if (col.flag) {
            names.push(col.name);
            values.push(table.softDelete.alive);
            continue;
        }
        if (col.autoTimestamp) {
            // created_at / updated_at are always filled in by the program, never by the admin
            names.push(col.name);
            values.push(NOW);
            continue;
        }
        if (col.locked || fields[col.name]) continue;

        const raw = input[col.name];
        const error = checkField(col, raw, "insert");
        if (error) { fields[col.name] = error; continue; }
        if (isBlank(raw)) continue; // left empty: the database default (or NULL) applies

        const result = validateValue(col, raw);
        names.push(col.name);
        values.push(col.secret ? hashPassword(result.value) : result.value);
    }

    if (Object.keys(fields).length > 0) throw httpError(400, "Some values are not valid.", fields);
    return { names, values };
}

/*
Purpose: Checks the changed values of an existing row and turns them into SET parts. Key columns and columns the admin may not set (including the deleted-or-not column) are refused.
Parameters:
       table: the table description
       input: { columnName: value } of the changed columns only
Return value:
       type: { names: string[], values: any[] }
       description: what to update; throws a 400 with per-field messages when anything is wrong
*/
function prepareUpdate(table, input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw httpError(400, "Send the changed values.");

    const byName = new Map(table.columns.map((col) => [col.name, col]));
    const fields = {};
    const names = [];
    const values = [];

    for (const [name, raw] of Object.entries(input)) {
        const col = byName.get(name);
        if (!col) { fields[name] = "Unknown column."; continue; }
        if (col.locked) { fields[name] = col.lockReason; continue; }
        if (col.primary) { fields[name] = "Key columns can't be changed."; continue; }
        if (col.secret && isBlank(raw)) continue; // blank password = keep the current one

        const error = checkField(col, raw, "edit");
        if (error) { fields[name] = error; continue; }

        names.push(name);
        if (isBlank(raw)) {
            values.push(null);
        } else {
            const result = validateValue(col, raw);
            values.push(col.secret ? hashPassword(result.value) : result.value);
        }
    }

    if (Object.keys(fields).length > 0) throw httpError(400, "Some values are not valid.", fields);
    if (names.length === 0) throw httpError(400, "Nothing was changed.");

    // Stamp the change time, even for tables whose updated_at has no ON UPDATE rule in the database
    for (const col of table.columns) {
        if (col.autoTimestamp === "updated") {
            names.push(col.name);
            values.push(NOW);
        }
    }
    return { names, values };
}

/*
Purpose: Wraps a route so thrown errors become clean JSON answers instead of crashes.
Parameters:
       handler: async (req, res) => void
Return value:
       type: function
       description: the Express route function
*/
const safe = (handler) => async (req, res) => {
    try {
        await handler(req, res);
    } catch (err) {
        if (err.status) return res.status(err.status).json({ error: err.message, fields: err.fields });
        if (err.type === "entity.too.large") return res.status(413).json({ error: "That image is larger than 5 MB." });

        const known = {
            ER_DUP_ENTRY: [409, "Another row already uses that value. It must be unique."],
            ER_NO_REFERENCED_ROW_2: [400, "That value points to a row that doesn't exist."],
            ER_ROW_IS_REFERENCED_2: [409, "Other rows still depend on this row, so it can't be removed."],
            ER_DATA_TOO_LONG: [400, "A value is too long for its column."],
            ER_BAD_NULL_ERROR: [400, "A required value is missing."],
            ER_TRUNCATED_WRONG_VALUE: [400, "A value is not in the right format."],
            ER_WARN_DATA_OUT_OF_RANGE: [400, "A number is out of range."],
        }[err.code];
        if (known) return res.status(known[0]).json({ error: known[1] });

        console.error(err);
        return res.status(500).json({ error: "Database error" });
    }
};

/*
Purpose: Adds the Data Manager and Inspector routes to the Express app. Every route needs an admin session.
Parameters:
       app: the Express app
       options: { pool, requireAdmin } the mysql2 pool and the admin-session middleware from server_connect.js
Return value:
       type: void
       description: NULL
*/
export function registerAdminDataRoutes(app, { pool, requireAdmin }) {
    const base = "/api/admin/tables/:name";

    // Save one picture. The browser sends the raw file as the request body (Content-Type: image/*); the answer is the link to store in the image column.
    app.post(
        "/api/admin/uploads",
        requireAdmin,
        express.raw({ type: "image/*", limit: UPLOAD_MAX_BYTES }),
        safe(async (req, res) => {
            if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw httpError(400, "Choose an image file to upload.");
            const ext = sniffImage(req.body);
            if (!ext) throw httpError(400, "Only PNG, JPG, WEBP or GIF images are accepted.");

            await fs.mkdir(UPLOAD_DIR, { recursive: true });
            const file = `${randomBytes(16).toString("hex")}.${ext}`;
            await fs.writeFile(UPLOAD_DIR + file, req.body, { flag: "wx" });

            console.log(`[data-manager] ${req.admin.email} uploaded ${file}`);
            res.status(201).json({ ok: true, url: `/uploads/${file}` });
        })
    );

    // The table's columns, key and deleted-or-not column.
    app.get(`${base}/schema`, requireAdmin, safe(async (req, res) => {
        const table = await loadTable(pool, req.params.name);
        if (!table) throw httpError(404, "That table doesn't exist.");
        res.json(table);
    }));

    // One page of rows without the deleted ones (newest key first unless ?sort=column&dir=asc|desc is given), optionally filtered by a search text.
    app.get(`${base}/rows`, requireAdmin, safe(async (req, res) => {
        const table = await loadTable(pool, req.params.name);
        if (!table) throw httpError(404, "That table doesn't exist.");

        const page = clampInt(req.query.page, 1, 1_000_000, 1);
        const pageSize = clampInt(req.query.pageSize, 1, PAGE_SIZE_MAX, 25);
        const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";

        // Rows marked as deleted (deleted-or-not column = deleted) are never listed.
        const conditions = [];
        const whereValues = [];
        if (table.softDelete) {
            conditions.push(`${esc(table.softDelete.column)} = ?`);
            whereValues.push(table.softDelete.alive);
        }
        if (q) {
            const like = `%${q.replace(/[\\%_]/g, (ch) => "\\" + ch)}%`;
            const searchable = table.columns.filter((col) => !col.secret && !col.flag && col.kind !== "binary" && col.kind !== "unsupported");
            if (searchable.length > 0) {
                conditions.push("(" + searchable.map((col) => `CAST(${esc(col.name)} AS CHAR) LIKE ?`).join(" OR ") + ")");
                whereValues.push(...searchable.map(() => like));
            }
        }
        const where = conditions.length > 0 ? "WHERE " + conditions.join(" AND ") : "";

        const [[{ n }]] = await pool.query(`SELECT COUNT(*) AS n FROM ${esc(table.name)} ${where}`, whereValues);

        // Optional sorting: only a real, sortable column of this table is ever used (the name is checked, never pasted into SQL as typed).
        const sortColumn = typeof req.query.sort === "string"
            ? table.columns.find((col) => col.name === req.query.sort && isSortableColumn(col))
            : null;
        const direction = req.query.dir === "desc" ? "DESC" : "ASC";
        // The key always comes last so rows with equal values keep a stable order between pages.
        const orderParts = table.primaryKey.filter((name) => name !== sortColumn?.name).map((name) => `${esc(name)} DESC`);
        if (sortColumn) orderParts.unshift(`${esc(sortColumn.name)} ${direction}`);
        const order = orderParts.length > 0 ? "ORDER BY " + orderParts.join(", ") : "";
        const [rows] = await pool.query(
            `SELECT ${table.columns.map(selectExpr).join(", ")} FROM ${esc(table.name)} ${where} ${order} LIMIT ? OFFSET ?`,
            [...whereValues, pageSize, (page - 1) * pageSize]
        );

        res.json({ table, rows, total: Number(n), page, pageSize });
    }));

    // One row, picked by its key (?key={"id":"12"}), for the editor page.
    app.get(`${base}/row`, requireAdmin, safe(async (req, res) => {
        const table = await loadTable(pool, req.params.name);
        if (!table) throw httpError(404, "That table doesn't exist.");

        let key;
        try { key = JSON.parse(String(req.query.key ?? "")); } catch { throw httpError(400, "Invalid row key."); }
        const where = keyWhere(table, key);

        const [rows] = await pool.query(
            `SELECT ${table.columns.map(selectExpr).join(", ")} FROM ${esc(table.name)} WHERE ${where.sql} LIMIT 1`,
            where.values
        );
        if (!rows[0]) throw httpError(404, "That row no longer exists.");
        if (table.softDelete && Number(rows[0][table.softDelete.column]) === table.softDelete.deleted) {
            throw httpError(404, "That row was deleted, so it can't be edited.");
        }
        res.json({ table, row: rows[0] });
    }));

    // Add a row.
    app.post(`${base}/rows`, requireAdmin, safe(async (req, res) => {
        const table = await loadTable(pool, req.params.name);
        if (!table) throw httpError(404, "That table doesn't exist.");

        const { names, values } = prepareInsert(table, req.body?.values);
        const sql = names.length > 0
            ? `INSERT INTO ${esc(table.name)} (${names.map(esc).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`
            : `INSERT INTO ${esc(table.name)} () VALUES ()`;
        const [result] = await pool.query(sql, values);

        console.log(`[data-manager] ${req.admin.email} added a row to ${table.name}`);
        res.status(201).json({ ok: true, insertId: result.insertId });
    }));

    // Change the given columns of one row.
    app.patch(`${base}/rows`, requireAdmin, safe(async (req, res) => {
        const table = await loadTable(pool, req.params.name);
        if (!table) throw httpError(404, "That table doesn't exist.");

        const where = keyWhere(table, req.body?.key);
        const { names, values } = prepareUpdate(table, req.body?.values);
        // A deleted (hidden) row can no longer be edited
        const notDeleted = table.softDelete ? ` AND ${esc(table.softDelete.column)} <> ?` : "";
        const [result] = await pool.query(
            `UPDATE ${esc(table.name)} SET ${names.map((name) => `${esc(name)} = ?`).join(", ")} WHERE ${where.sql}${notDeleted}`,
            [...values, ...where.values, ...(table.softDelete ? [table.softDelete.deleted] : [])]
        );
        if (result.affectedRows === 0) throw httpError(404, "That row no longer exists.");

        console.log(`[data-manager] ${req.admin.email} edited a row in ${table.name}`);
        res.json({ ok: true });
    }));

    // Delete one row: a table with a deleted-or-not column only has it flipped; any other table loses the row for good.
    app.delete(`${base}/rows`, requireAdmin, safe(async (req, res) => {
        const table = await loadTable(pool, req.params.name);
        if (!table) throw httpError(404, "That table doesn't exist.");

        const where = keyWhere(table, req.body?.key);

        // Rows are never removed from the database: "delete" only flips the table's deleted-or-not column.
        if (!table.softDelete) {
            throw httpError(400, "This table has no deleted-or-not column, so its rows can't be deleted here.");
        }

        // Never let an admin hide the account they are signed in with (they could lock everyone out).
        if (table.name === "admins" && table.columns.some((col) => col.name === "email")) {
            const [own] = await pool.query(`SELECT email FROM ${esc(table.name)} WHERE ${where.sql} LIMIT 1`, where.values);
            if (own[0] && String(own[0].email).toLowerCase() === req.admin.email) {
                throw httpError(409, "You can't delete the admin account you're signed in with.");
            }
        }

        const [result] = await pool.query(
            `UPDATE ${esc(table.name)} SET ${esc(table.softDelete.column)} = ? WHERE ${where.sql}`,
            [table.softDelete.deleted, ...where.values]
        );
        if (result.affectedRows === 0) throw httpError(404, "That row no longer exists.");
        console.log(`[data-manager] ${req.admin.email} deleted (hid) a row in ${table.name}`);
        res.json({ ok: true, mode: "soft" });
    }));
}