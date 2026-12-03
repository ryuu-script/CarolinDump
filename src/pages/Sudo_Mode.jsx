/*
Purpose: Admin-only Sudo Mode workspace: browser-style tabs (Inspector, Data Manager) attached to a content panel that shows the chosen tool in place; the picked table follows the admin from tab to tab.
Dependencies:
         JSX: components/Sudo_Back.jsx
         CSS: stylesheets/sudo_mode.css
         JS: NULL
*/

// imports
import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import Sudo_Back from "../components/Sudo_Back.jsx";
import "../stylesheets/sudo_mode.css";

// The admin tools, shown as tabs. The first one is the default.
const TOOLS = [
    { key: "inspector", label: "Inspector", hue: "peach", to: "/sudo/inspector" },
    { key: "data", label: "Data Manager", hue: "green", to: "/sudo/data" },
];

/*
Purpose: Finds which tool a Sudo Mode address belongs to.
Parameters:
       pathname: the current path
Return value:
       type: object
       description: the matching tool; "/sudo" itself shows the first tool
*/
const toolOf = (pathname) =>
    TOOLS.find((tool) => pathname === tool.to || pathname.startsWith(`${tool.to}/`)) ?? TOOLS[0];

/*
Purpose: Reads the table name out of a Sudo Mode address such as "/sudo/data/bathrooms" or "/sudo/inspector/reviews/..." .
Parameters:
       pathname: the current path
Return value:
       type: string | null
       description: the table name, or null on a table list
*/
const tableOf = (pathname) => {
    const match = /^\/sudo\/(?:inspector|data)\/([^/]+)/.exec(pathname);
    if (!match) return null;
    try { return decodeURIComponent(match[1]); } catch { return null; }
};

/*
Purpose: Renders the Sudo Mode title, the tabs and the panel (the nested route) under them.
Parameters: NULL
Return value:
       type: JSX.Element
       description: the Sudo Mode workspace
*/
function Sudo_Mode() {
    const location = useLocation();
    const active = toolOf(location.pathname);

    // The table the admin picked on either tab: the other tab opens the same table.
    // It is kept until the admin leaves Sudo Mode (this page closes), then everything starts fresh.
    const currentTable = tableOf(location.pathname);
    const [pickedTable, setPickedTable] = useState(currentTable);
    if (currentTable && currentTable !== pickedTable) setPickedTable(currentTable);

    return (
        <main className="sudo-page is-wide" style={{ "--hue": `var(--${active.hue})` }}>
            <header className="sudo-header">
                <div className="sudo-heading">
                    <h1 className="sudo-title">Sudo Mode</h1>
                </div>
                <Sudo_Back exact fallback="/admin" label="Back to dashboard" />
            </header>

            <div className="sudo-workspace">
                <nav className="sudo-tabs" aria-label="Admin tools">
                    {TOOLS.map((tool) => {
                        const isActive = tool.key === active.key;
                        return (
                            <Link
                                key={tool.key}
                                replace
                                className={`sudo-tab${isActive ? " is-active" : ""}`}
                                style={{ "--hue": `var(--${tool.hue})` }}
                                to={!isActive && pickedTable ? `${tool.to}/${encodeURIComponent(pickedTable)}` : tool.to}
                                aria-current={isActive ? "page" : undefined}
                            >
                                {tool.label}
                            </Link>
                        );
                    })}
                </nav>

                <section className="sudo-panel" aria-label={active.label}>
                    <Outlet />
                </section>
            </div>
        </main>
    );
}

export default Sudo_Mode;