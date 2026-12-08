/*
Purpose: Admin login form that lets admins into the admin dashboard.
Dependencies:
         JSX: components/Logo.jsx
         CSS: stylesheets/login.css
         JS: authentication/admin_auth.js
*/

// imports
import { useId, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { adminLogin, getAdmin } from "../authentication/admin_auth.js";
import Logo from "../components/Logo.jsx";
import "../stylesheets/login.css";

/*
Purpose: Wraps icon paths in a shared stroke SVG that inherits the current text color.
Parameters:
       className: optional CSS class name for sizing and styling
       children: SVG shapes to draw
Return value:
       type: JSX.Element
       description: the stroke icon SVG
*/
function FieldIcon({ className = "admin-field-icon", children }) {
    return (
        <svg
            className={className}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
        >
            {children}
        </svg>
    );
}

const ICONS = {
    shield: (
        <FieldIcon className="admin-badge-icon">
            <path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" />
            <path d="M9.5 12l1.8 1.8L15 10" />
        </FieldIcon>
    ),
    mail: (
        <FieldIcon>
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="M3 7l9 6 9-6" />
        </FieldIcon>
    ),
    lock: (
        <FieldIcon>
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </FieldIcon>
    ),
    eye: (
        <FieldIcon className="admin-toggle-icon">
            <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
            <circle cx="12" cy="12" r="3" />
        </FieldIcon>
    ),
    eyeOff: (
        <FieldIcon className="admin-toggle-icon">
            <path d="M10.7 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a18.5 18.5 0 0 1-3.2 4.2" />
            <path d="M6.6 6.6A18.3 18.3 0 0 0 2 12s3.5 7 10 7a10.2 10.2 0 0 0 5.4-1.6" />
            <path d="M14.1 14.1a3 3 0 0 1-4.2-4.2" />
            <path d="M3 3l18 18" />
        </FieldIcon>
    ),
    back: (
        <FieldIcon className="admin-btn-icon">
            <path d="M19 12H5" />
            <path d="M11 6l-6 6 6 6" />
        </FieldIcon>
    ),
    alert: (
        <FieldIcon className="admin-error-icon">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v4" />
            <path d="M12 16h.01" />
        </FieldIcon>
    ),
};

/*
Purpose: Shows the admin login form and redirects admins who are already signed in.
Parameters: NULL
Return value:
       type: JSX.Element
       description: the login page
*/
function Login_Admin() {
    const navigate = useNavigate();
    const emailId = useId();
    const passwordId = useId();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);

    // After logging in, show the loading screen, which then continues to /admin.
    const afterLogin = `/loading?to=${encodeURIComponent("/admin")}`;

    if (getAdmin()) return <Navigate to={afterLogin} replace />;

    /*
    Purpose: Checks the admin's email and password, then continues to the loading screen or shows an error.
    Parameters:
           e: form submit event
    Return value:
           type: Promise<void>
           description: resolves when the login attempt is finished
    */
    async function onSubmit(e) {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        const result = await adminLogin(email, password);
        if (result.ok) {
            navigate(afterLogin, { replace: true });
        } else {
            setError(result.error);
            setPassword("");
            setShowPassword(false);
            setBusy(false);
        }
    }

    return (
        <main className="admin-login">
            <form className="admin-form" onSubmit={onSubmit} noValidate>
                <header className="admin-header">
                    <div className="admin-brand">
                        <Logo size={4.2} />
                        <span className="admin-badge">
                            {ICONS.shield}
                            <span>Admin Portal</span>
                        </span>
                    </div>
                    <h1 className="admin-title">Admin Login</h1>
                </header>

                <div className="admin-fields">
                    <div className="admin-field">
                        <label htmlFor={emailId} className="admin-label">
                            Email address
                        </label>
                        <div className="admin-input-wrap">
                            {ICONS.mail}
                            <input
                                id={emailId}
                                type="email"
                                placeholder="admin@usc.edu.ph"
                                name="email"
                                autoComplete="username"
                                value={email}
                                disabled={busy}
                                onChange={(e) => {
                                    setEmail(e.target.value);
                                    if (error) setError("");
                                }}
                                required
                                autoFocus
                            />
                        </div>
                    </div>

                    <div className="admin-field">
                        <label htmlFor={passwordId} className="admin-label">
                            Password
                        </label>
                        <div className="admin-input-wrap">
                            {ICONS.lock}
                            <input
                                id={passwordId}
                                type={showPassword ? "text" : "password"}
                                placeholder="Enter your password"
                                name="password"
                                autoComplete="current-password"
                                value={password}
                                disabled={busy}
                                onChange={(e) => {
                                    setPassword(e.target.value);
                                    if (error) setError("");
                                }}
                                required
                            />
                            <button
                                type="button"
                                className="admin-password-toggle"
                                aria-label={showPassword ? "Hide password" : "Show password"}
                                aria-pressed={showPassword}
                                disabled={busy}
                                onClick={() => setShowPassword((visible) => !visible)}
                            >
                                {showPassword ? ICONS.eyeOff : ICONS.eye}
                            </button>
                        </div>
                    </div>
                </div>

                <div className="admin-error-slot" role="alert" aria-live="polite">
                    {error && (
                        <p className="admin-error">
                            {ICONS.alert}
                            <span>{error}</span>
                        </p>
                    )}
                </div>

                <div className="admin-actions">
                    <Link className="admin-back" to="/">
                        {ICONS.back}
                        <span>Back</span>
                    </Link>
                    <button
                        className="admin-submit"
                        type="submit"
                        disabled={busy || !email.trim() || !password}
                    >
                        {busy ? (
                            <span className="admin-dots" role="status" aria-label="Checking">
                                <span /><span /><span />
                            </span>
                        ) : "Log in"}
                    </button>
                </div>
            </form>
        </main>
    );
}

export default Login_Admin;