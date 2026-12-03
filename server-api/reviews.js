/*
Purpose: Loads comfort room reviews from, and sends a signed-in USC student's review to, the Express API.
Dependencies:
         JSX: NULL
         JS: server_connect.js (the /api/reviews route it calls at runtime)
*/

const API_BASE = import.meta.env.VITE_API_URL ?? "/api";

export const MAX_COMMENT_LENGTH = 150;

/*
Purpose: Loads submitted reviews from the Express API, optionally for a single building.
Parameters:
       options: { building?: string, signal?: AbortSignal }
Return value:
       type: Promise<Object[]>
       description: review rows { id, bathroom_id, user_email, rating, comment, created_at, building, room_code, unit }; throws on HTTP or format errors
*/
export async function fetchReviews({ building, signal } = {}) {
    const query = building ? `?building=${encodeURIComponent(building)}` : "";
    const res = await fetch(`${API_BASE}/reviews${query}`, { signal });

    if (!res.ok) {
        throw new Error(`Could not load reviews (HTTP ${res.status})`);
    }

    const data = await res.json();
    if (!Array.isArray(data)) {
        throw new Error("Unexpected response from the server");
    }
    return data;
}

/*
Purpose: Submits a comfort room review. A student sends their Google ID token for backend verification; a signed-in admin sends their admin session token instead (no Google account needed).
Parameters:
       payload: { building: string, bathroomId: number | null, room_code: string, unit: string, rating: number, comment: string, idToken: string (Google ID token or admin session token) }
Return value:
       type: Promise<{ ok: true, review: Object } | { ok: false, status: number, error: string }>
       description: ok true with the saved review on success; otherwise ok false with the HTTP status and error message
*/
export async function submitReview({ building, bathroomId, room_code, unit, rating, comment, idToken }) {
    let res;
    try {
        const headers = { "Content-Type": "application/json" };
        if (typeof idToken === "string" && idToken.trim()) {
            headers.Authorization = `Bearer ${idToken.trim()}`;
        }
        res = await fetch(`${API_BASE}/reviews`, {
            method: "POST",
            headers,
            body: JSON.stringify({
                building,
                bathroomId,
                room_code,
                unit,
                rating,
                comment,
            }),
        });
    } catch {
        return { ok: false, status: 0, error: "Can't reach the server. Is it running?" };
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
        return {
            ok: false,
            status: res.status,
            error: data.error ?? `Could not submit your review (HTTP ${res.status}).`,
        };
    }

    return { ok: true, review: data.review };
}