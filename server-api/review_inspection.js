/*
Purpose: Loads every submitted review for admins, and sends an admin's accept or reject decision to the Express API.
Dependencies:
         JSX: NULL
         JS: authentication/admin_auth.js, server_connect.js (the /api/admin/reviews routes it calls at runtime)
*/

import { adminFetch } from "../src/authentication/admin_auth.js";

export const REJECT_NOTE_MAX_LENGTH = 500;

/*
Purpose: Loads all reviews (pending and published) from the Express API.
Parameters:
       options: { signal?: AbortSignal }
Return value:
       type: Promise<Object[]>
       description: review rows { id, bathroom_id, user_email, rating, comment, status, created_at, building, room_code, unit }; throws on HTTP or format errors (the error's status field holds the HTTP status, 401 when the admin session has expired)
*/
export async function fetchAdminReviews({ signal } = {}) {
    const res = await adminFetch("/admin/reviews", { signal });

    if (!res.ok) {
        const err = new Error(`Could not load reviews (HTTP ${res.status})`);
        err.status = res.status;
        throw err;
    }

    const data = await res.json();
    if (!Array.isArray(data)) {
        throw new Error("Unexpected response from the server");
    }
    return data;
}

/*
Purpose: Sends one admin decision (accept or reject) for a review to the Express API.
Parameters:
       path: route after /api, for example "/admin/reviews/12/accept"
       body: JSON object sent with the request
Return value:
       type: Promise<{ ok: true } | { ok: false, status: number, error: string }>
       description: ok true on success; otherwise ok false with the HTTP status (0 when the server is unreachable) and an error message
*/
async function postDecision(path, body) {
    let res;
    try {
        res = await adminFetch(path, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
    } catch {
        return { ok: false, status: 0, error: "Can't reach the server. Is it running?" };
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
        return {
            ok: false,
            status: res.status,
            error: data.error ?? `Something went wrong (HTTP ${res.status}).`,
        };
    }
    return { ok: true };
}

/*
Purpose: Accepts a pending review so it is published on the User Reviews page.
Parameters:
       id: the review's id
Return value:
       type: Promise<{ ok: true } | { ok: false, status: number, error: string }>
       description: the result of the accept request
*/
export function acceptReview(id) {
    return postDecision(`/admin/reviews/${encodeURIComponent(id)}/accept`, {});
}

/*
Purpose: Rejects a review: the server emails the reviewer the reasons and then hides the review (it stays in the database).
Parameters:
       id: the review's id
       details: { reasons: string[], note: string } the reasons picked by the admin and an optional extra message
Return value:
       type: Promise<{ ok: true } | { ok: false, status: number, error: string }>
       description: the result of the reject request; the review is only hidden when the email was sent
*/
export function rejectReview(id, { reasons, note }) {
    return postDecision(`/admin/reviews/${encodeURIComponent(id)}/reject`, { reasons, note });
}