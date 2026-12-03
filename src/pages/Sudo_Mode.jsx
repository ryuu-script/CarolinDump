/*
Purpose: Admin-only Sudo Mode page: two pill buttons that open the admin tools, the Data Manager and the Inspector.
Dependencies:
         JSX: components/Sudo_Back.jsx
         CSS: stylesheets/sudo_mode.css
         JS: NULL
*/

// imports
import { Link } from "react-router-dom";
import Sudo_Back from "../components/Sudo_Back.jsx";
import "../stylesheets/sudo_mode.css";

// The admin tools, shown side by side as pill buttons.
const TOOLS = [
    { key: "data", label: "Data Manager", hue: "green", to: "/sudo/data" },
    { key: "inspector", label: "Inspector", hue: "peach", to: "/sudo/inspector" },
];

/*
Purpose: Renders the Sudo Mode page with a Back button and the two admin tool pills.
Parameters: NULL
Return value:
       type: JSX.Element
       description: the Sudo Mode page
*/
function Sudo_Mode() {
    return (
        <main className="sudo-page">
            <header className="sudo-header">
                <div className="sudo-heading">
                    <h1 className="sudo-title">Sudo Mode</h1>
                </div>
            </header>

            <div className="sudo-toolbar">
                <Sudo_Back fallback="/admin" label="Back to dashboard" />
            </div>

            <nav className="sudo-tools" aria-label="Admin tools">
                {TOOLS.map((tool) => (
                    <Link key={tool.key} className="sudo-pill" style={{ "--hue": `var(--${tool.hue})` }} to={tool.to}>
                        {tool.label}
                    </Link>
                ))}
            </nav>
        </main>
    );
}

export default Sudo_Mode;