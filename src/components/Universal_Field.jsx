/*
Purpose: One smart input for any database column. It looks at the column's type and shows the matching control (number box, text box, dropdown, checkboxes, date picker, ...), and number boxes refuse letters and symbols as they are typed.
Dependencies:
         JSX: NULL
         CSS: stylesheets/data_manager.css
         JS: server-api/column_rules.js
*/

// imports
import { useId } from "react";
import { describeLimits, sanitizeInput } from "../../server-api/column_rules.js";
import "../stylesheets/data_manager.css";

const LONG_TEXT_EDITOR_LIMIT = 60000;

/*
Purpose: Renders the label, the right input for the column, a hint about what it accepts, and any error message.
Parameters:
       column: the column description from the server
       value: the current value (string, or list of strings for SET columns)
       onChange: called with the new value when the admin types or picks
       error: message to show under the field, or empty
       mode: "insert" when adding a row, "edit" when changing one
       readOnlyValue: shown instead of an input when the column cannot be edited here
Return value:
       type: JSX.Element
       description: the field
*/
function Universal_Field({ column, value, onChange, error, mode, readOnlyValue }) {
    const id = useId();
    const hintId = `${id}-hint`;
    const errorId = `${id}-error`;

    const keyLocked = mode === "edit" && column.primary;
    const locked = column.locked || keyLocked;
    const required = !column.nullable && (mode === "edit" || !column.hasDefault) && !column.secret;

    let lockText = "";
    if (column.locked) lockText = column.lockReason;
    else if (keyLocked) lockText = "Key column. Changing it could break links to this row.";

    const emptyLabel = mode === "insert" && column.hasDefault && !column.nullable
        ? "Default"
        : column.nullable ? "NULL" : "Select…";
    const placeholder = column.secret && mode === "edit"
        ? "Leave blank to keep the current password"
        : column.nullable ? "NULL" : mode === "insert" && column.hasDefault ? "Default" : "";

    const describedBy = [hintId, error ? errorId : null].filter(Boolean).join(" ");
    const common = { id, "aria-describedby": describedBy, "aria-invalid": error ? "true" : undefined };

    /*
    Purpose: Passes a typed or pasted value through the column's rules before it reaches the form.
    Parameters:
           e: the input change event
    Return value:
           type: void
           description: NULL
    */
    const handleText = (e) => onChange(sanitizeInput(column, e.target.value));

    let control;
    if (locked) {
        control = (
            <div className="dm-locked" id={id} role="textbox" aria-readonly="true" aria-describedby={describedBy}>
                {readOnlyValue === null || readOnlyValue === undefined || readOnlyValue === ""
                    ? <span className="dm-null">{mode === "insert" ? "Set automatically" : "NULL"}</span>
                    : String(readOnlyValue)}
            </div>
        );
    } else if (column.kind === "enum" || column.kind === "boolean") {
        const options = column.kind === "boolean" ? ["0", "1"] : column.options;
        control = (
            <select {...common} className="dm-input" value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
                <option value="">{emptyLabel}</option>
                {options.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
        );
    } else if (column.kind === "set") {
        const chosen = Array.isArray(value) ? value : [];
        control = (
            <div className="dm-checks" role="group" id={id} aria-describedby={describedBy}>
                {column.options.map((option) => (
                    <label key={option} className="dm-check">
                        <input
                            type="checkbox"
                            checked={chosen.includes(option)}
                            onChange={(e) => onChange(e.target.checked ? [...chosen, option] : chosen.filter((item) => item !== option))}
                        />
                        <span>{option}</span>
                    </label>
                ))}
            </div>
        );
    } else if (column.kind === "longtext" || column.kind === "json") {
        control = (
            <textarea
                {...common}
                className={`dm-input dm-textarea${column.kind === "json" ? " is-mono" : ""}`}
                rows={5}
                maxLength={Math.min(column.maxBytes ?? LONG_TEXT_EDITOR_LIMIT, LONG_TEXT_EDITOR_LIMIT)}
                spellCheck={column.kind !== "json"}
                placeholder={placeholder}
                value={value ?? ""}
                onChange={(e) => onChange(e.target.value)}
            />
        );
    } else if (column.kind === "date") {
        control = <input {...common} className="dm-input" type="date" value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
    } else if (column.kind === "datetime") {
        control = <input {...common} className="dm-input" type="datetime-local" step="1" value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
    } else if (column.kind === "time") {
        control = <input {...common} className="dm-input" type="time" step="1" value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
    } else if (["integer", "decimal", "float", "year"].includes(column.kind)) {
        const decimal = column.kind === "decimal" ? column.scale > 0 : column.kind === "float";
        control = (
            <input
                {...common}
                className="dm-input"
                type="text"
                inputMode={decimal ? "decimal" : "numeric"}
                autoComplete="off"
                placeholder={placeholder}
                value={value ?? ""}
                onChange={handleText}
            />
        );
    } else {
        control = (
            <input
                {...common}
                className="dm-input"
                type={column.secret ? "password" : "text"}
                inputMode={column.format === "email" ? "email" : undefined}
                autoComplete={column.secret ? "new-password" : "off"}
                maxLength={column.maxLength}
                placeholder={placeholder}
                value={value ?? ""}
                onChange={handleText}
            />
        );
    }

    return (
        <div className={`dm-field${error ? " has-error" : ""}${locked ? " is-locked" : ""}`}>
            <div className="dm-field-head">
                <label className="dm-label" htmlFor={id}>{column.secret ? `${column.name} (password)` : column.name}</label>
                <span className="dm-type">{column.sqlType}</span>
                {required && !locked && <span className="dm-required">required</span>}
            </div>
            {control}
            <p className="dm-hint" id={hintId}>{lockText || describeLimits(column)}</p>
            {error && <p className="dm-error" id={errorId} role="alert">{error}</p>}
        </div>
    );
}

export default Universal_Field;