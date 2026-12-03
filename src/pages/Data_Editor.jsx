/*
Purpose: The universal editor page of the Data Manager: adds a row to, or edits a row of, ANY table. It builds the form from the table's columns, so every column gets the right kind of input and wrong values are blocked, and the deleted-or-not column (1 or 0) can never be changed by hand.
Dependencies:
         JSX: components/Sudo_Back.jsx, components/Universal_Field.jsx
         CSS: stylesheets/sudo_mode.css, stylesheets/data_manager.css
         JS: server-api/data_manager.js, server-api/column_rules.js
*/

// imports
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { checkField, isBlank } from "../../server-api/column_rules.js";
import { fetchTableRow, fetchTableSchema, insertRow, updateRow } from "../../server-api/data_manager.js";
import Sudo_Back from "../components/Sudo_Back.jsx";
import Universal_Field from "../components/Universal_Field.jsx";
import "../stylesheets/sudo_mode.css";
import "../stylesheets/data_manager.css";

/*
Purpose: Converts a stored value into what the form field shows.
Parameters:
       column: the column description
       value: the value from the database (as JSON)
Return value:
       type: string | string[]
       description: the field value; empty for NULL and for secrets
*/
function toFormValue(column, value) {
    if (value === null || value === undefined || column.secret) return column.kind === "set" ? [] : "";
    if (typeof value === "object") return JSON.stringify(value);
    if (column.kind === "set") return String(value).split(",").filter(Boolean);
    if (column.kind === "datetime") return String(value).replace(" ", "T").replace(/\.\d+$/, "");
    return String(value);
}

/*
Purpose: Tells whether two field values are the same.
Parameters:
       a: first value
       b: second value
Return value:
       type: boolean
       description: true when they are equal
*/
const sameValue = (a, b) => (Array.isArray(a) || Array.isArray(b) ? (a ?? []).join(",") === (b ?? []).join(",") : (a ?? "") === (b ?? ""));

/*
Purpose: Renders the add/edit form for a table row.
Parameters: NULL
Return value:
       type: JSX.Element
       description: the editor page; adds a row when there is no ?key= in the address, edits that row otherwise
*/
function Data_Editor() {
    const { tableName } = useParams();
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();

    const keyParam = searchParams.get("key");
    const editing = keyParam !== null;
    const mode = editing ? "edit" : "insert";
    const listPath = `/sudo/data/${encodeURIComponent(tableName)}`;

    const [table, setTable] = useState(null);
    const [initial, setInitial] = useState({});
    const [values, setValues] = useState({});
    const [storedRow, setStoredRow] = useState({});
    const [errors, setErrors] = useState({});
    const [status, setStatus] = useState("loading");
    const [loadError, setLoadError] = useState("");
    const [formError, setFormError] = useState("");
    const [saving, setSaving] = useState(false);

    // Load the table's columns (and the row when editing)
    useEffect(() => {
        const controller = new AbortController();
        setStatus("loading");
        setLoadError("");

        const load = async () => {
            if (editing) {
                let key;
                try { key = JSON.parse(keyParam); } catch { throw new Error("Invalid row key."); }
                const { table: t, row } = await fetchTableRow(tableName, key, { signal: controller.signal });
                return { t, row };
            }
            return { t: await fetchTableSchema(tableName, { signal: controller.signal }), row: null };
        };

        load()
            .then(({ t, row }) => {
                const start = {};
                for (const col of t.columns) start[col.name] = toFormValue(col, row ? row[col.name] : null);
                setTable(t);
                setStoredRow(row ?? {});
                setInitial(start);
                setValues(start);
                setErrors({});
                setStatus("ready");
            })
            .catch((err) => {
                if (err.name === "AbortError") return;
                if (err.status === 401) {
                    navigate("/admin/login", { replace: true });
                    return;
                }
                setLoadError(err.message || "Something went wrong.");
                setStatus("error");
            });

        return () => controller.abort();
    }, [tableName, keyParam, editing, navigate]);

    // The columns an admin can type into (everything else is shown read-only)
    const editable = useMemo(
        () => (table ? table.columns.filter((col) => !col.locked && !(editing && col.primary)) : []),
        [table, editing]
    );
    const dirty = useMemo(
        () => editable.some((col) => !sameValue(values[col.name], initial[col.name])),
        [editable, values, initial]
    );

    /*
    Purpose: Stores a field's new value and clears its error.
    Parameters:
           name: column name
           value: the new value
    Return value:
           type: void
           description: NULL
    */
    const setField = (name, value) => {
        setValues((v) => ({ ...v, [name]: value }));
        setErrors((e) => (e[name] ? { ...e, [name]: "" } : e));
        setFormError("");
    };

    /*
    Purpose: Checks the form, then adds the row or saves the changed columns.
    Parameters:
           e: the form submit event
    Return value:
           type: Promise<void>
           description: goes back to the table page on success
    */
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (saving) return;

        // Only changed columns are checked and sent when editing; every filled column is sent when adding.
        const payload = {};
        const found = {};
        for (const col of editable) {
            const value = values[col.name];
            if (editing && sameValue(value, initial[col.name])) continue;
            if (col.secret && editing && isBlank(value)) continue;
            if (!editing && isBlank(value)) {
                const problem = checkField(col, value, mode);
                if (problem) found[col.name] = problem;
                continue;
            }
            const problem = checkField(col, value, mode);
            if (problem) found[col.name] = problem;
            payload[col.name] = isBlank(value) ? null : value;
        }

        if (Object.keys(found).length > 0) {
            setErrors(found);
            setFormError("Fix the highlighted fields and try again.");
            return;
        }
        if (editing && Object.keys(payload).length === 0) {
            setFormError("Nothing was changed.");
            return;
        }

        setSaving(true);
        setFormError("");
        try {
            if (editing) {
                await updateRow(tableName, JSON.parse(keyParam), payload);
            } else {
                await insertRow(tableName, payload);
            }
            navigate(listPath, { state: { notice: editing ? "Row saved." : "Row added." } });
        } catch (err) {
            if (err.status === 401) {
                navigate("/admin/login", { replace: true });
                return;
            }
            if (err.fields) setErrors(err.fields);
            setFormError(err.message || "Could not save.");
            setSaving(false);
        }
    };

    const flagColumn = table?.softDelete?.column;

    return (
        <main className="sudo-page is-narrow">
            <header className="sudo-header">
                <div className="sudo-heading">
                    <p className="dm-crumb">{`Data Manager › ${tableName}`}</p>
                    <h1 className="sudo-title sudo-title-hue" style={{ "--hue-page": `var(--${editing ? "yellow" : "green"})` }}>
                        {editing ? "Edit row" : "Add row"}
                    </h1>
                </div>
            </header>

            <div className="sudo-toolbar">
                <Sudo_Back fallback={listPath} label="Back to table" />
            </div>

            {status === "loading" ? (
                <div className="sudo-message" role="status" aria-live="polite"><p>Loading form…</p></div>
            ) : status === "error" ? (
                <div className="sudo-message" role="alert"><p>{loadError}</p></div>
            ) : (
                <form className="dm-form" onSubmit={handleSubmit} noValidate>
                    {table.columns.map((col) => (
                        <Universal_Field
                            key={col.name}
                            column={col}
                            mode={mode}
                            value={values[col.name]}
                            error={errors[col.name]}
                            onChange={(value) => setField(col.name, value)}
                            readOnlyValue={col.flag
                                ? (editing ? `${storedRow[col.name]}  (${Number(storedRow[col.name]) === table.softDelete.deleted ? "deleted" : "in use"})` : `${table.softDelete.alive}  (in use)`)
                                : editing ? storedRow[col.name] : null}
                        />
                    ))}

                    {flagColumn && (
                        <p className="dm-hint">{`"${flagColumn}" tells the app whether a row is deleted. It is set by the system, never by hand.`}</p>
                    )}

                    {formError && <p className="dm-error dm-form-error" role="alert">{formError}</p>}

                    <div className="dm-form-actions">
                        <button type="button" className="dm-btn" onClick={() => navigate(listPath)} disabled={saving}>Cancel</button>
                        <button type="submit" className="dm-btn is-green" disabled={saving || (editing && !dirty)}>
                            {saving ? "Saving…" : editing ? "Save changes" : "Add row"}
                        </button>
                    </div>
                </form>
            )}
        </main>
    );
}

export default Data_Editor;