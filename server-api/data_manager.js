/*
Purpose: Loads and changes the rows of any database table for the Data Manager and Inspector pages.
Dependencies:
         JSX: NULL
         JS: authentication/admin_auth.js, server_connect.js / admin_data_routes.js (the /api/admin/tables/:name routes it calls at runtime)
*/

import { adminFetch } from "../src/authentication/admin_auth.js";

/*
Purpose: Calls one of the table routes and turns failures into errors the pages can show.
Parameters:
       path: route after /api/admin/tables/, such as "bathrooms/rows?page=1"
       options: { method?, body?, signal? }
Return value:
       type: Promise<Object>
       description: the parsed JSON answer; on failure throws an Error with status (HTTP status, 401 when the admin session expired) and fields ({ column: message } when the server rejected specific values)
*/
async function call(path, { method = "GET", body, signal } = {}) {
    const options = { method, signal };
    if (body !== undefined) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(body);
    }

    let res;
    try {
        res = await adminFetch(`/admin/tables/${path}`, options);
    } catch (err) {
        if (err.name === "AbortError") throw err;
        throw Object.assign(new Error("Can't reach the server. Is it running?"), { status: 0 });
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw Object.assign(new Error(data.error ?? `Something went wrong (HTTP ${res.status}).`), {
            status: res.status,
            fields: data.fields ?? null,
        });
    }
    return data;
}

const enc = encodeURIComponent;

/*
Purpose: Loads a table's description (columns, key, deleted-or-not column).
Parameters:
       table: table name
       options: { signal?: AbortSignal }
Return value:
       type: Promise<{ name, columns, primaryKey, softDelete, editable }>
       description: the table description
*/
export const fetchTableSchema = (table, { signal } = {}) => call(`${enc(table)}/schema`, { signal });

/*
Purpose: Loads one page of a table's rows together with the table description.
Parameters:
       table: table name
       options: { page?, pageSize?, q? (search text), sort? (column name), dir? ("asc" or "desc"), signal? }
Return value:
       type: Promise<{ table, rows, total, page, pageSize }>
       description: the rows of the page and how many rows match in total
*/
export function fetchTableRows(table, { page = 1, pageSize = 25, q = "", sort = "", dir = "asc", signal } = {}) {
    const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q) query.set("q", q);
    if (sort) {
        query.set("sort", sort);
        query.set("dir", dir === "desc" ? "desc" : "asc");
    }
    return call(`${enc(table)}/rows?${query}`, { signal });
}

/*
Purpose: Loads one row by its primary key, together with the table description.
Parameters:
       table: table name
       key: { primaryKeyColumn: value }
       options: { signal?: AbortSignal }
Return value:
       type: Promise<{ table, row }>
       description: the row as it is stored (secret values masked)
*/
export const fetchTableRow = (table, key, { signal } = {}) => call(`${enc(table)}/row?key=${enc(JSON.stringify(key))}`, { signal });

/*
Purpose: Adds a row.
Parameters:
       table: table name
       values: { column: value } of the values the admin filled in
Return value:
       type: Promise<{ ok: true, insertId: number }>
       description: the server's answer; throws when a value is rejected
*/
export const insertRow = (table, values) => call(`${enc(table)}/rows`, { method: "POST", body: { values } });

/*
Purpose: Changes columns of one row.
Parameters:
       table: table name
       key: { primaryKeyColumn: value } of the row
       values: { column: value } of the changed columns only
Return value:
       type: Promise<{ ok: true }>
       description: the server's answer; throws when a value is rejected
*/
export const updateRow = (table, key, values) => call(`${enc(table)}/rows`, { method: "PATCH", body: { key, values } });

/*
Purpose: Deletes one row (hides it when the table has a deleted-or-not column, removes it for good otherwise).
Parameters:
       table: table name
       key: { primaryKeyColumn: value } of the row
Return value:
       type: Promise<{ ok: true, mode: "soft" | "hard" }>
       description: the server's answer
*/
export const deleteRow = (table, key) => call(`${enc(table)}/rows`, { method: "DELETE", body: { key } });

/*
Purpose: Uploads one picture to the server.
Parameters:
       file: the File chosen in the browser
Return value:
       type: Promise<string>
       description: the link to store in the image column (for example /uploads/ab12.png); throws when the file is refused
*/
export async function uploadImage(file) {
    let res;
    try {
        res = await adminFetch("/admin/uploads", { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
    } catch {
        throw Object.assign(new Error("Can't reach the server. Is it running?"), { status: 0 });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.url) throw Object.assign(new Error(data.error ?? `Upload failed (HTTP ${res.status}).`), { status: res.status });
    return data.url;
}

/*
Purpose: Picks the primary key values out of a row.
Parameters:
       table: the table description
       row: one row from fetchTableRows
Return value:
       type: Object
       description: { primaryKeyColumn: value }
*/
export const rowKey = (table, row) => Object.fromEntries(table.primaryKey.map((name) => [name, row[name]]));