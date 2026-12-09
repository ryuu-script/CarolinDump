/*
Purpose: Lists every table in the database (new tables appear automatically) and opens the chosen one inside the Sudo Mode panel; shared by the Data Manager and the Inspector.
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

/*
Purpose: Renders the database tables as a grid of clickable cards.
Parameters:
       basePath: path the table links open, for example "/sudo/data" (the table name is added at the end)
       hue: name of the accent colour of the page ("green", "peach", ...)
Return value:
       type: JSX.Element
       description: the table picker
*/
function Table_Picker({ basePath, hue }) {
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

    return (
        <div className="sudo-embed">
            <section className="sudo-section" aria-labelledby="sudo-tables-heading">
                <div className="sudo-section-head">
                    <h2 id="sudo-tables-heading" className="sudo-section-title">Choose a Table</h2>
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
                        <button type="button" className="sudo-retry" onClick={() => setAttempt((n) => n + 1)}>
                            Try again
                        </button>
                    </div>
                ) : tables.length === 0 ? (
                    <div className="sudo-message" role="status" aria-live="polite">
                        <p>No tables found</p>
                    </div>
                ) : (
                    <ul className="sudo-table-grid" aria-label="Database tables">
                        {tables.map((table, index) => (
                            <li key={table.name} style={{ "--i": index }}>
                                <Link
                                    className="sudo-table-item"
                                    style={{ "--hue": `var(--${hue})` }}
                                    to={`${basePath}/${encodeURIComponent(table.name)}`}
                                >
                                    <span className="sudo-table-name">{table.name}</span>
                                    <span className="sudo-table-rows">
                                        <span className="sudo-table-count">{table.row_count}</span>
                                        {table.row_count === 1 ? "row" : "rows"}
                                    </span>
                                    <span className="sudo-table-arrow" aria-hidden="true">›</span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}

export default Table_Picker;