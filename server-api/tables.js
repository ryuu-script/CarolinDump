/*
Purpose: Loads the list of database tables (with row counts) from the Express API for the Sudo Mode page.
Dependencies:
         JSX: NULL
         JS: authentication/admin_auth.js, server_connect.js (the /api/admin/tables route it calls at runtime)
*/

import { adminFetch } from "../src/authentication/admin_auth.js";

/*
Purpose: Loads every table in the database from the Express API.
Parameters:
       options: { signal?: AbortSignal }
Return value:
       type: Promise<{ name: string, row_count: number }[]>
       description: one entry per table, sorted by name; throws on HTTP or format errors (the error's status field holds the HTTP status, 401 when the admin session has expired)
*/
export async function fetchTables({ signal } = {}) {
    const res = await adminFetch("/admin/tables", { signal });

    if (!res.ok) {
        const err = new Error(`Could not load tables (HTTP ${res.status})`);
        err.status = res.status;
        throw err;
    }

    const data = await res.json();
    if (!Array.isArray(data)) {
        throw new Error("Unexpected response from the server");
    }
    return data;
}