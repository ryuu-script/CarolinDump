/*
Purpose: Shows the rows of any table in pages with a search box. In "inspect" mode it is read-only (Inspector); in "manage" mode it also has Add, Edit and Delete (Data Manager).
Dependencies:
         JSX: components/Sudo_Back.jsx
         CSS: stylesheets/sudo_mode.css, stylesheets/data_manager.css
         JS: server-api/data_manager.js, server-api/column_rules.js
*/

// imports
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { isSortableColumn } from "../../server-api/column_rules.js";
import { deleteRow, fetchTableRows, rowKey } from "../../server-api/data_manager.js";
import Sudo_Back from "../components/Sudo_Back.jsx";
import "../stylesheets/sudo_mode.css";
import "../stylesheets/data_manager.css";

const PAGE_SIZE = 25;

/*
Purpose: Renders one cell: NULL in a muted style, the deleted-or-not column as a coloured chip, everything else as text.
Parameters:
       column: the column description
       value: the cell value
       softDelete: the table's deleted-or-not info, or null
Return value:
       type: JSX.Element
       description: the cell content
*/
function Cell({ column, value, softDelete }) {
    if (value === null || value === undefined) return <span className="dm-null">NULL</span>;
    if (column.flag) {
        const deleted = Number(value) === softDelete.deleted;
        return <span className={`dm-chip ${deleted ? "is-off" : "is-on"}`}>{String(value)}</span>;
    }
    const text = typeof value === "object" ? JSON.stringify(value) : String(value);
    return <span className="dm-cell-text" title={text}>{text}</span>;
}

/*
Purpose: Renders the table page for the Inspector or the Data Manager.
Parameters:
       mode: "inspect" for the read-only Inspector, "manage" for the Data Manager
       tableName: the table to show
Return value:
       type: JSX.Element
       description: the table page
*/
function Table_BrowserView({ mode, tableName }) {
    const navigate = useNavigate();
    const location = useLocation();
    const manage = mode === "manage";
    const base = manage ? "/sudo/data" : "/sudo/inspector";

    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");
    const [query, setQuery] = useState("");
    const [sort, setSort] = useState(null); // null = default order, otherwise { column, dir: "asc" | "desc" }
    const [data, setData] = useState(null);
    const [status, setStatus] = useState("loading");
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    const [notice, setNotice] = useState(location.state?.notice ?? "");
    const [confirm, setConfirm] = useState(null);
    const [busy, setBusy] = useState(false);
    const [deleteError, setDeleteError] = useState("");

    // Wait a moment after typing before searching
    useEffect(() => {
        const timer = setTimeout(() => {
            setQuery(search.trim());
            setPage(1);
        }, 300);
        return () => clearTimeout(timer);
    }, [search]);

    // Load the page of rows
    useEffect(() => {
        const controller = new AbortController();
        setStatus("loading");
        setError("");

        fetchTableRows(tableName, { page, pageSize: PAGE_SIZE, q: query, sort: sort?.column, dir: sort?.dir, signal: controller.signal })
            .then((result) => {
                setData(result);
                setStatus("ready");
            })
            .catch((err) => {
                if (err.name === "AbortError") return;
                if (err.status === 401) {
                    navigate("/admin/login", { replace: true });
                    return;
                }
                setError(err.message || "Something went wrong.");
                setStatus("error");
            });

        return () => controller.abort();
    }, [tableName, page, query, sort, attempt, navigate]);

    // Clear the "saved" message that the editor page passes along
    useEffect(() => {
        if (location.state?.notice) navigate(location.pathname, { replace: true, state: null });
    }, [location, navigate]);

    /*
    Purpose: Sorts by the clicked column (ascending first); clicking the same column again switches between ascending and descending.
    Parameters:
           columnName: name of the clicked column
    Return value:
           type: void
           description: NULL
    */
    const handleSort = (columnName) => {
        setSort((current) =>
            current?.column === columnName
                ? { column: columnName, dir: current.dir === "asc" ? "desc" : "asc" }
                : { column: columnName, dir: "asc" }
        );
        setPage(1);
    };

    const table = data?.table;
    const shownColumns = table ? table.columns.filter((col) => !col.flag) : []; // the deleted-or-not column is never shown
    const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

    /*
    Purpose: Deletes the row chosen in the confirmation box, then reloads the page of rows.
    Parameters: NULL
    Return value:
           type: Promise<void>
           description: NULL
    */
    const handleDelete = useCallback(async () => {
        if (!confirm || busy) return;
        setBusy(true);
        setDeleteError("");
        try {
            await deleteRow(tableName, rowKey(table, confirm));
            setNotice("Row deleted (hidden from the app, still in the database).");
            setConfirm(null);
            setAttempt((n) => n + 1);
        } catch (err) {
            if (err.status === 401) {
                navigate("/admin/login", { replace: true });
                return;
            }
            setDeleteError(err.message);
        } finally {
            setBusy(false);
        }
    }, [confirm, busy, tableName, table, navigate]);

    return (
        <div className="sudo-embed">
            <header className="sudo-header">
                <div className="sudo-heading">
                    <h2 className="sudo-title sudo-title-hue" style={{ "--hue-page": `var(--${manage ? "green" : "peach"})` }}>{tableName}</h2>
                </div>
            </header>

            <div className="sudo-toolbar">
                <Sudo_Back exact fallback={base} label="Back to table list" />
                <div className="dm-toolbar-end">
                    <input
                        className="dm-input dm-search"
                        type="search"
                        placeholder="Search rows…"
                        aria-label={`Search ${tableName}`}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                    {manage && (
                        <Link className="dm-btn is-green" to={`${base}/${encodeURIComponent(tableName)}/edit`}>+ Add row</Link>
                    )}
                </div>
            </div>

            {notice && (
                <div className="dm-notice" role="status">
                    <span>{notice}</span>
                    <button type="button" className="dm-notice-close" onClick={() => setNotice("")} aria-label="Dismiss">×</button>
                </div>
            )}

            {manage && table && table.editable && !table.softDelete && (
                <div className="dm-notice is-warn" role="status">
                    This table has no deleted-or-not column, so its rows can be added and edited but not deleted.
                </div>
            )}

            {manage && table && !table.editable && (
                <div className="dm-notice is-warn" role="status">
                    This table has no usable primary key, so rows can be added but not edited or deleted.
                </div>
            )}

            {status === "error" ? (
                <div className="sudo-message" role="alert">
                    <p>{error}</p>
                    <button type="button" className="sudo-retry" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
                </div>
            ) : !table ? (
                <div className="sudo-message" role="status" aria-live="polite"><p>Loading rows…</p></div>
            ) : (
                <>
                    <div className="dm-meta">
                        <span aria-live="polite">{`${data.total} ${data.total === 1 ? "row" : "rows"}${query ? " found" : ""}`}</span>
                        {status === "loading" && <span>Updating…</span>}
                    </div>

                    {data.rows.length === 0 ? (
                        <div className="sudo-message" role="status"><p>{query ? "No rows match your search." : "This table is empty."}</p></div>
                    ) : (
                        <div className="dm-table-wrap" tabIndex={0} aria-label={`Rows of ${tableName}`}>
                            <table className="dm-table">
                                <thead>
                                    <tr>
                                        {manage && table.editable && <th className="dm-actions-head" scope="col">Actions</th>}
                                        {shownColumns.map((col) => {
                                            const active = sort?.column === col.name;
                                            return (
                                                <th
                                                    key={col.name}
                                                    scope="col"
                                                    title={col.sqlType}
                                                    aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                                                >
                                                    {isSortableColumn(col) ? (
                                                        <button
                                                            type="button"
                                                            className={`dm-sort${active ? " is-active" : ""}`}
                                                            onClick={() => handleSort(col.name)}
                                                            title={active ? `Sorted ${sort.dir === "asc" ? "A to Z" : "Z to A"}, click to reverse` : `Sort by ${col.name}`}
                                                        >
                                                            <span>{col.name}</span>
                                                            <span className="dm-sort-arrow" aria-hidden="true">
                                                                {active ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}
                                                            </span>
                                                        </button>
                                                    ) : (
                                                        col.name
                                                    )}
                                                </th>
                                            );
                                        })}
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.rows.map((row, index) => {
                                        const deleted = table.softDelete && Number(row[table.softDelete.column]) === table.softDelete.deleted;
                                        const key = table.editable ? rowKey(table, row) : null;
                                        return (
                                            <tr key={key ? JSON.stringify(key) : index} className={deleted ? "is-deleted" : ""}>
                                                {manage && table.editable && (
                                                    <td className="dm-actions">
                                                        {deleted ? (
                                                            <span className="dm-tag">Deleted</span>
                                                        ) : (
                                                            <>
                                                                <Link
                                                                    className="dm-btn is-small is-yellow"
                                                                    to={`${base}/${encodeURIComponent(tableName)}/edit?key=${encodeURIComponent(JSON.stringify(key))}`}
                                                                >
                                                                    Edit
                                                                </Link>
                                                                {table.softDelete && (
                                                                    <button type="button" className="dm-btn is-small is-red" onClick={() => { setDeleteError(""); setConfirm(row); }}>
                                                                        Delete
                                                                    </button>
                                                                )}
                                                            </>
                                                        )}
                                                </td>
                                                )}
                                                {shownColumns.map((col) => (
                                                    <td key={col.name}><Cell column={col} value={row[col.name]} softDelete={table.softDelete} /></td>
                                                ))}
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {totalPages > 1 && (
                        <nav className="dm-pager" aria-label="Pages">
                            <button type="button" className="dm-btn is-small" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>‹ Prev</button>
                            <span>{`Page ${page} of ${totalPages}`}</span>
                            <button type="button" className="dm-btn is-small" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next ›</button>
                        </nav>
                    )}
                </>
            )}

            {confirm && table && table.softDelete && (
                <div className="dm-overlay" role="presentation" onClick={() => !busy && setConfirm(null)}>
                    <div className="dm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="dm-confirm-title" onClick={(e) => e.stopPropagation()}>
                        <h2 id="dm-confirm-title" className="dm-dialog-title">Delete this row?</h2>
                        <p className="dm-dialog-text">
                            {`It will be marked as deleted (${table.softDelete.column} = ${table.softDelete.deleted}) and hidden from the app and from editing. The data stays in the database.`}
                        </p>
                        <p className="dm-dialog-row">
                            {table.primaryKey.map((name) => `${name}: ${confirm[name]}`).join(", ")}
                        </p>
                        {deleteError && <p className="dm-error" role="alert">{deleteError}</p>}
                        <div className="dm-dialog-actions">
                            <button type="button" className="dm-btn" onClick={() => setConfirm(null)} disabled={busy}>Cancel</button>
                            <button type="button" className="dm-btn is-red" onClick={handleDelete} disabled={busy}>{busy ? "Deleting…" : "Delete"}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

/*
Purpose: Shows the table page and starts it fresh (search, page, sorting) whenever another table or the other tool is opened.
Parameters:
       mode: "inspect" for the read-only Inspector, "manage" for the Data Manager
Return value:
       type: JSX.Element
       description: the table page
*/
function Table_Browser({ mode }) {
    const { tableName } = useParams();
    return <Table_BrowserView key={`${mode}:${tableName}`} mode={mode} tableName={tableName} />;
}

export default Table_Browser;