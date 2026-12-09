/*
Purpose: Works out, from a database column's definition, what kind of value it accepts, and checks values against it. The same rules run in the browser (the Data Manager blocks wrong characters while typing) and on the server (which never trusts the browser), so a table added to the database later is understood automatically.
Dependencies:
         JSX: NULL
         JS: NULL (pure JavaScript, no Node or browser APIs, so it can be imported on both sides)
*/

// A TINYINT(1) column with one of these names is a "deleted or not" flag (1 or 0). Admins can never type a value into it.
// "alive" names: 1 = row is in use, 0 = row is deleted.  "dead" names: 1 = row is deleted, 0 = row is in use.
// Add a name here when a future table uses a different one.
export const FLAG_ALIVE_NAMES = /^(is_)?(visible|active|enabled|shown|published)$/i;
export const FLAG_DEAD_NAMES = /^(is_)?(deleted|removed|hidden|archived)$/i;

// Columns holding password hashes: shown masked, typed as a password, and hashed by the server before saving.
export const SECRET_COLUMNS = /^password_hash$/i;
// Columns that hold pictures (img1, image_url, photo, ...): their values are links, so sorting by them is pointless
export const IMAGE_COLUMNS = /^(img|image|photo|picture|pic|thumbnail)/i;

// Timestamp columns the program fills in by itself: created_at is set when a row is added, updated_at on every change. They are never shown in the editor and can't be sent by hand.
export const AUTO_TIMESTAMP_CREATED = /^(created|inserted)_(at|on)$/i;
export const AUTO_TIMESTAMP_UPDATED = /^(updated|modified)_(at|on)$/i;

// Uploaded pictures are saved by the server under /uploads and a column stores that link only.
export const UPLOAD_URL = /^\/uploads\/[a-f0-9]{32}\.(png|jpg|webp|gif)$/;

const INT_RANGES = {
    tinyint: { signed: ["-128", "127"], unsigned: ["0", "255"] },
    smallint: { signed: ["-32768", "32767"], unsigned: ["0", "65535"] },
    mediumint: { signed: ["-8388608", "8388607"], unsigned: ["0", "16777215"] },
    int: { signed: ["-2147483648", "2147483647"], unsigned: ["0", "4294967295"] },
    bigint: { signed: ["-9223372036854775808", "9223372036854775807"], unsigned: ["0", "18446744073709551615"] },
};

const TEXT_BYTES = { tinytext: 255, text: 65535, mediumtext: 16777215, longtext: 4294967295 };

/*
Purpose: Reads the quoted options out of an ENUM or SET column type, such as enum('pending','accepted').
Parameters:
       columnType: the column type text from the database
Return value:
       type: string[]
       description: the options in order, with doubled quotes turned back into single quotes
*/
function parseOptions(columnType) {
    const options = [];
    for (const match of String(columnType).matchAll(/'((?:[^']|'')*)'/g)) {
        options.push(match[1].replaceAll("''", "'"));
    }
    return options;
}

/*
Purpose: Turns one row of the database's column list into a description the editor can use: what kind of value, its limits, and whether an admin may type into it.
Parameters:
       c: { name, dataType, columnType, charMax, prec, scale, nullable, key, def, extra } as read from information_schema.COLUMNS
Return value:
       type: Object
       description: { name, sqlType, kind, nullable, hasDefault, primary, autoIncrement, generated, onUpdate, secret, flag, locked, lockReason, ... plus limits such as min, max, maxLength, options }. kind is one of integer, boolean, decimal, float, text, longtext, enum, set, date, datetime, time, year, json, binary, unsupported
*/
export function describeColumn(c) {
    const dataType = String(c.dataType).toLowerCase();
    const columnType = String(c.columnType);
    const extra = String(c.extra ?? "").toLowerCase();
    const unsigned = /unsigned/i.test(columnType);
    const hasDefault = (c.def !== null && c.def !== undefined) || extra.includes("default_generated");

    const spec = {
        name: String(c.name),
        sqlType: columnType,
        dataType,
        kind: "unsupported",
        nullable: c.nullable === "YES",
        hasDefault,
        primary: c.key === "PRI",
        autoIncrement: extra.includes("auto_increment"),
        generated: extra.includes("generated") && !extra.includes("default_generated"),
        onUpdate: extra.includes("on update"),
        unsigned,
        secret: false,
        flag: false,
        locked: false,
        lockReason: "",
    };

    if (dataType === "tinyint" && /^tinyint\(1\)/i.test(columnType)) {
        spec.kind = "boolean";
    } else if (INT_RANGES[dataType] || dataType === "integer") {
        const range = INT_RANGES[dataType === "integer" ? "int" : dataType][unsigned ? "unsigned" : "signed"];
        spec.kind = "integer";
        spec.min = range[0];
        spec.max = range[1];
    } else if (dataType === "decimal" || dataType === "numeric") {
        spec.kind = "decimal";
        spec.precision = Number(c.prec ?? 10);
        spec.scale = Number(c.scale ?? 0);
    } else if (["float", "double", "real"].includes(dataType)) {
        spec.kind = "float";
    } else if (dataType === "char" || dataType === "varchar") {
        spec.kind = "text";
        spec.maxLength = Number(c.charMax ?? 255);
        if (/email/i.test(spec.name)) spec.format = "email";
    } else if (TEXT_BYTES[dataType]) {
        spec.kind = "longtext";
        spec.maxBytes = TEXT_BYTES[dataType];
    } else if (dataType === "enum") {
        spec.kind = "enum";
        spec.options = parseOptions(columnType);
    } else if (dataType === "set") {
        spec.kind = "set";
        spec.options = parseOptions(columnType);
    } else if (dataType === "date") {
        spec.kind = "date";
    } else if (dataType === "datetime" || dataType === "timestamp") {
        spec.kind = "datetime";
        spec.timestamp = dataType === "timestamp";
    } else if (dataType === "time") {
        spec.kind = "time";
    } else if (dataType === "year") {
        spec.kind = "year";
    } else if (dataType === "json") {
        spec.kind = "json";
    } else if (/binary|blob|^bit$/.test(dataType)) {
        spec.kind = "binary";
    }

    if (spec.kind === "text" && IMAGE_COLUMNS.test(spec.name)) spec.image = true;

    if (spec.kind === "datetime") {
        if (AUTO_TIMESTAMP_CREATED.test(spec.name)) spec.autoTimestamp = "created";
        else if (AUTO_TIMESTAMP_UPDATED.test(spec.name)) spec.autoTimestamp = "updated";
    }

    if (spec.kind === "text" && SECRET_COLUMNS.test(spec.name)) {
        spec.secret = true;
        spec.minLength = 4;
        spec.maxLength = 200;
    }

    return spec;
}

/*
Purpose: Tells whether the rows can be sorted by a column: not passwords, picture links, binary or unsupported values.
Parameters:
       col: one column description from describeColumn
Return value:
       type: boolean
       description: true when the column header may be clicked to sort
*/
export const isSortableColumn = (col) =>
    !col.secret && col.kind !== "binary" && col.kind !== "unsupported" && !IMAGE_COLUMNS.test(col.name);

/*
Purpose: Describes a whole table from its column list: every column, the primary key, and which column (if any) says whether a row is deleted. Also decides which columns an admin is not allowed to type into.
Parameters:
       rawColumns: the rows of information_schema.COLUMNS for one table, in column order
Return value:
       type: { columns: Object[], primaryKey: string[], softDelete: { column, alive, deleted } | null, editable: boolean }
       description: editable is true when the table has a usable primary key, which is needed to edit or delete one row
*/
export function describeTable(rawColumns) {
    const columns = rawColumns.map(describeColumn);

    let softDelete = null;
    for (const col of columns) {
        if (col.kind !== "boolean") continue;
        const dead = FLAG_DEAD_NAMES.test(col.name);
        if (!dead && !FLAG_ALIVE_NAMES.test(col.name)) continue;
        col.flag = true;
        softDelete = { column: col.name, alive: dead ? 0 : 1, deleted: dead ? 1 : 0 };
        break;
    }

    for (const col of columns) {
        if (col.flag) {
            col.locked = true;
            col.lockReason = "Managed automatically. Use Delete on the table page; it can't be typed in.";
        } else if (col.autoIncrement) {
            col.locked = true;
            col.hidden = true;
            col.lockReason = "Numbered automatically by the database.";
        } else if (col.autoTimestamp) {
            col.locked = true;
            col.hidden = true;
            col.lockReason = col.autoTimestamp === "created" ? "Set automatically when the row is added." : "Updated automatically whenever the row changes.";
        } else if (col.generated) {
            col.locked = true;
            col.lockReason = "Calculated by the database.";
        } else if (col.onUpdate) {
            col.locked = true;
            col.lockReason = "Updated automatically whenever the row changes.";
        } else if (col.kind === "binary" || col.kind === "unsupported") {
            col.locked = true;
            col.lockReason = "This column type can't be edited here.";
        }
    }

    const primaryKey = columns.filter((col) => col.primary).map((col) => col.name);
    const keyUsable = primaryKey.length > 0 && columns.filter((col) => col.primary).every((col) => col.kind !== "binary" && col.kind !== "unsupported");

    return { columns, primaryKey, softDelete, editable: keyUsable };
}

/*
Purpose: Removes characters a column can never hold while the admin types, so a number box does not accept letters or symbols.
Parameters:
       spec: the column description from describeColumn
       text: what the text box now contains
Return value:
       type: string
       description: the text with every disallowed character removed and over-long input shortened (text columns are returned unchanged)
*/
export function sanitizeInput(spec, text) {
    let s = String(text ?? "");
    const negative = !spec.unsigned && s.trimStart().startsWith("-");

    switch (spec.kind) {
        case "integer": {
            const digits = s.replace(/\D/g, "").slice(0, Math.max(spec.max.length, spec.min.replace("-", "").length));
            return (negative ? "-" : "") + digits;
        }
        case "decimal": {
            s = s.replace(/[^\d.]/g, "");
            const dot = s.indexOf(".");
            let whole = dot === -1 ? s : s.slice(0, dot);
            let fraction = dot === -1 ? "" : s.slice(dot + 1).replaceAll(".", "");
            whole = whole.slice(0, Math.max(spec.precision - spec.scale, 1));
            fraction = fraction.slice(0, spec.scale);
            const keepDot = dot !== -1 && spec.scale > 0;
            return (negative ? "-" : "") + whole + (keepDot ? "." + fraction : "");
        }
        case "float": {
            s = s.replace(/[^\d.]/g, "");
            const dot = s.indexOf(".");
            if (dot !== -1) s = s.slice(0, dot + 1) + s.slice(dot + 1).replaceAll(".", "");
            return (negative ? "-" : "") + s.slice(0, 24);
        }
        case "year":
            return s.replace(/\D/g, "").slice(0, 4);
        case "text":
            return spec.format === "email" ? s.replace(/\s/g, "") : s;
        default:
            return s;
    }
}

/*
Purpose: Tells whether a form value counts as "left empty".
Parameters:
       raw: a string, a list of strings (SET columns), null or undefined
Return value:
       type: boolean
       description: true for null, undefined, an empty string, or an empty list
*/
export function isBlank(raw) {
    return raw === null || raw === undefined || raw === "" || (Array.isArray(raw) && raw.length === 0);
}

/*
Purpose: Checks that a calendar date really exists (rejects 2026-02-30).
Parameters:
       y: year number
       m: month number (1-12)
       d: day number
Return value:
       type: boolean
       description: true when the date exists
*/
function realDate(y, m, d) {
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/*
Purpose: Checks one non-empty value against a column's rules and converts it to the exact form that is saved.
Parameters:
       spec: the column description from describeColumn
       raw: the value (a string, or a list of strings for SET columns); must not be empty
Return value:
       type: { ok: true, value: string } | { ok: false, error: string }
       description: the cleaned value to save, or a short message that tells the admin what is wrong
*/
export function validateValue(spec, raw) {
    const fail = (error) => ({ ok: false, error });
    const pass = (value) => ({ ok: true, value });

    if (spec.kind === "set") {
        if (!Array.isArray(raw)) return fail("Pick from the listed options.");
        if (!raw.every((item) => spec.options.includes(item))) return fail("Pick from the listed options.");
        return pass(spec.options.filter((option) => raw.includes(option)).join(","));
    }
    if (typeof raw !== "string") return fail("Invalid value.");
    const text = raw;

    switch (spec.kind) {
        case "integer": {
            const t = text.trim();
            if (!/^-?\d+$/.test(t)) return fail("Whole numbers only.");
            if (spec.unsigned && t.startsWith("-")) return fail("Can't be negative.");
            const n = BigInt(t);
            if (n < BigInt(spec.min) || n > BigInt(spec.max)) return fail(`Must be between ${spec.min} and ${spec.max}.`);
            return pass(n.toString());
        }
        case "boolean":
            return text === "0" || text === "1" ? pass(text) : fail("Must be 0 or 1.");
        case "decimal": {
            const t = text.trim();
            if (!/^-?\d+(\.\d+)?$/.test(t)) return fail("Numbers only, such as 12.50.");
            if (spec.unsigned && t.startsWith("-")) return fail("Can't be negative.");
            const [whole, fraction = ""] = t.replace("-", "").split(".");
            const wholeDigits = whole.replace(/^0+/, "").length;
            if (fraction.length > spec.scale) {
                return fail(spec.scale === 0 ? "Whole numbers only." : `At most ${spec.scale} digits after the decimal point.`);
            }
            if (wholeDigits > spec.precision - spec.scale) return fail(`At most ${spec.precision - spec.scale} digits before the decimal point.`);
            return pass(t);
        }
        case "float": {
            const t = text.trim();
            if (!/^-?\d+(\.\d+)?$/.test(t) || !Number.isFinite(Number(t))) return fail("Numbers only, such as 3.14.");
            if (spec.unsigned && t.startsWith("-")) return fail("Can't be negative.");
            return pass(t);
        }
        case "text": {
            if (spec.image && !UPLOAD_URL.test(text)) return fail("Upload an image (PNG, JPG, WEBP or GIF).");
            if (spec.format === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return fail("Enter a valid email address.");
            if ([...text].length > spec.maxLength) return fail(`At most ${spec.maxLength} characters.`);
            if (spec.minLength && [...text].length < spec.minLength) return fail(`At least ${spec.minLength} characters.`);
            return pass(text);
        }
        case "longtext": {
            if (new TextEncoder().encode(text).length > spec.maxBytes) return fail("Too long for this column.");
            return pass(text);
        }
        case "enum":
            return spec.options.includes(text) ? pass(text) : fail("Pick one of the listed options.");
        case "date": {
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
            if (!m || !realDate(Number(m[1]), Number(m[2]), Number(m[3])) || Number(m[1]) < 1000) return fail("Enter a real date.");
            return pass(text);
        }
        case "datetime": {
            const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text);
            if (!m || !realDate(Number(m[1]), Number(m[2]), Number(m[3])) || Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6] ?? 0) > 59) {
                return fail("Enter a real date and time.");
            }
            const year = Number(m[1]);
            if (spec.timestamp ? year < 1970 || year > 2038 : year < 1000) return fail(spec.timestamp ? "Year must be between 1970 and 2038." : "Enter a real date and time.");
            return pass(`${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6] ?? "00"}`);
        }
        case "time": {
            const m = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text);
            if (!m || Number(m[1]) > 23 || Number(m[2]) > 59 || Number(m[3] ?? 0) > 59) return fail("Enter a real time.");
            return pass(`${m[1]}:${m[2]}:${m[3] ?? "00"}`);
        }
        case "year": {
            if (!/^\d{4}$/.test(text) || Number(text) < 1901 || Number(text) > 2155) return fail("Enter a year between 1901 and 2155.");
            return pass(text);
        }
        case "json": {
            try { JSON.parse(text); } catch { return fail("Not valid JSON."); }
            return pass(text);
        }
        default:
            return fail("This column type can't be edited here.");
    }
}

/*
Purpose: Checks one form field the way the whole form needs it: empty values are allowed or refused depending on the column and on whether a row is being added or edited.
Parameters:
       spec: the column description from describeColumn
       raw: the field's current value
       mode: "insert" when adding a row, "edit" when changing one
Return value:
       type: string | null
       description: a message to show under the field, or null when the value is fine
*/
export function checkField(spec, raw, mode) {
    if (isBlank(raw)) {
        if (mode === "edit" && !spec.nullable) return "Required. This column can't be empty.";
        if (mode === "insert" && !spec.nullable && !spec.hasDefault) return "Required.";
        return null;
    }
    const result = validateValue(spec, raw);
    return result.ok ? null : result.error;
}

/*
Purpose: Writes a one-line hint under a field that tells the admin what the column accepts.
Parameters:
       spec: the column description from describeColumn
Return value:
       type: string
       description: for example "Whole number from 0 to 255" or "Up to 50 characters"
*/
export function describeLimits(spec) {
    switch (spec.kind) {
        case "integer": return `Whole number from ${spec.min} to ${spec.max}`;
        case "boolean": return "0 or 1";
        case "decimal": return spec.scale === 0
            ? `Whole number, up to ${spec.precision} digits`
            : `Number, up to ${spec.precision - spec.scale} digits before and ${spec.scale} after the decimal point`;
        case "float": return "Number";
        case "text": return spec.image ? "Image file: PNG, JPG, WEBP or GIF, up to 5 MB" : spec.secret ? `Password, ${spec.minLength} to ${spec.maxLength} characters` : spec.format === "email" ? `Email address, up to ${spec.maxLength} characters` : `Up to ${spec.maxLength} characters`;
        case "longtext": return "Long text";
        case "enum": return "Pick one option";
        case "set": return "Pick any of the options";
        case "date": return "Date";
        case "datetime": return "Date and time";
        case "time": return "Time";
        case "year": return "Year, 1901 to 2155";
        case "json": return "Valid JSON";
        default: return "";
    }
}