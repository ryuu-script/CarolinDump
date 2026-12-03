/*
Purpose: Admin-only Sudo Mode page: lists every database table as a clickable list and links to the admin tools (data management, review inspection, admin accounts).
Dependencies:
         JSX: NULL
         CSS: stylesheets/sudo_mode.css
         JS: server-api/tables.js
*/

// imports
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { fetchTables } from "../../server-api/tables.js";
import "../stylesheets/sudo_mode.css";

// Admin tools shown above the table list.
// `to` is the page the card opens. A card without `to` is shown greyed out as "Coming soon".
// Replace the placeholder routes below with real pages later.
const ACTIONS = [
    {
        key: "add",
        label: "Add Entries",
        description: "Add new entries to the database tables (Manage Data).",
        hue: "green",
        to: null,
    },
    {
        key: "edit",
        label: "Edit Data",
        description: "Edit the values of existing data in the database tables.",
        hue: "yellow",
        to: null,
    },
    {
        key: "reviews",
        label: "Inspect Reviews",
        description: "Check submitted reviews and remove the ones that are not appropriate.",
        hue: "peach",
        to: "/sudo/reviews", // Review Inspection page
    },
    {
        key: "admins",
        label: "Admin Accounts",
        description: "Register, modify, or remove admin accounts.",
        hue: "lavender",
        to: null,
    },
];

/*
Purpose: Shows one admin tool as a card: a link when it has a page, or a greyed-out button when it is not built yet.
Parameters:
       label: name of the tool
       description: one short sentence about what the tool does
       hue: name of the colour used for the card
       to: page the card opens, or null when the tool is not available yet
Return value:
       type: JSX.Element
       description: the tool card
*/
function ActionCard({ label, description, hue, to }) {
    const style = { "--hue": `var(--${hue})` };
    const content = (
        <>
            <span className="sudo-action-label">{label}</span>
            <span className="sudo-action-text">{description}</span>
            {!to && <span className="sudo-action-soon">Coming soon</span>}
        </>
    );

    if (!to) {
        return (
            <button type="button" className="sudo-action" style={style} disabled title="Not available yet">
                {content}
            </button>
        );
    }
    return (
        <Link className="sudo-action" style={style} to={to}>
            {content}
        </Link>
    );
}

/*
Purpose: Renders the Sudo Mode page with a Back button, the admin tool cards, and the clickable list of database tables.
Parameters: NULL
Return value:
       type: JSX.Element
       description: the Sudo Mode page
*/
function Sudo_Mode() {
    const navigate = useNavigate();

    const [tables, setTables] = useState([]);
    const [status, setStatus] = useState("loading");
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);

    // Load the table list from the API
    useEffect(() => {
        const controller = new AbortController();

        setStatus("loading");
        setError("");

        fetchTables({ signal: controller.signal })
            .then((rows) => {
                setTables(rows);
                setStatus("ready");
            })
            .catch((err) => {
                if (err.name === "AbortError") return;
                if (err.status === 401) {
                    // The admin session expired (or the server restarted): sign in again.
                    navigate("/admin/login", { replace: true });
                    return;
                }
                setError(err.message || "Something went wrong.");
                setStatus("error");
            });

        return () => controller.abort();
    }, [attempt, navigate]);

    /*
    Purpose: Navigates back to the previous in-app page, or to /admin (Admin Dashboard) as the fallback.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleBack = () => {
        if (window.history.state?.idx > 0) {
            navigate(-1);
        } else {
            navigate("/admin");
        }
    };

    return (
        <main className="sudo-page">
            <header className="sudo-header">
                <div className="sudo-heading">
                    <h1 className="sudo-title">Sudo Mode</h1>
                    <p className="sudo-subtitle">
                        Admin tools for managing the CarolinDump database.
                    </p>
                </div>
            </header>

            <div className="sudo-toolbar">
                <button
                    type="button"
                    className="sudo-back-btn"
                    onClick={handleBack}
                    aria-label="Back to dashboard"
                >
                    <svg
                        className="sudo-back-icon"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        focusable="false"
                    >
                        <path d="M19 12H5" />
                        <path d="M12 19l-7-7 7-7" />
                    </svg>
                    <span>Back</span>
                </button>
            </div>

            <section className="sudo-section" aria-labelledby="sudo-tools-heading">
                <h2 id="sudo-tools-heading" className="sudo-section-title">Admin tools</h2>
                <div className="sudo-actions">
                    {ACTIONS.map((action) => (
                        <ActionCard
                            key={action.key}
                            label={action.label}
                            description={action.description}
                            hue={action.hue}
                            to={action.to}
                        />
                    ))}
                </div>
            </section>

            <section className="sudo-section" aria-labelledby="sudo-tables-heading">
                <div className="sudo-section-head">
                    <h2 id="sudo-tables-heading" className="sudo-section-title">Database tables</h2>
                    {status === "ready" && (
                        <p className="sudo-count" aria-live="polite">
                            {`${tables.length} ${tables.length === 1 ? "table" : "tables"}`}
                        </p>
                    )}
                </div>

                {status === "loading" ? (
                    <div className="sudo-message" role="status" aria-live="polite">
                        <p>Loading tables…</p>
                    </div>
                ) : status === "error" ? (
                    <div className="sudo-message" role="alert">
                        <p>{error}</p>
                        <button
                            type="button"
                            className="sudo-retry"
                            onClick={() => setAttempt((n) => n + 1)}
                        >
                            Try again
                        </button>
                    </div>
                ) : tables.length === 0 ? (
                    <div className="sudo-message" role="status" aria-live="polite">
                        <p>No tables found</p>
                    </div>
                ) : (
                    <ul className="sudo-table-list" aria-label="Database tables">
                        {tables.map((table, index) => (
                            <li key={table.name} style={{ "--i": index }}>
                                <Link
                                    className="sudo-table-item"
                                    to={`/sudo/tables/${encodeURIComponent(table.name)}`}
                                >
                                    <span className="sudo-table-name">{table.name}</span>
                                    <span className="sudo-table-rows">
                                        {`${table.row_count} ${table.row_count === 1 ? "row" : "rows"}`}
                                    </span>
                                    <span className="sudo-table-arrow" aria-hidden="true">›</span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </main>
    );
}

export default Sudo_Mode;