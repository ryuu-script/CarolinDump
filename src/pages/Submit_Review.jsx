/*
Purpose: Dedicated page where verified USC (@usc.edu.ph) students rate and review campus comfort room units.
Dependencies:
         JSX: NULL
         CSS: stylesheets/submit_review.css
         JS: authentication/auth.js, data/buildings.js, server-api/bathrooms.js, server-api/reviews.js
*/

// imports
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { getAdmin, getAdminToken, signOutAdmin } from "../authentication/admin_auth.js";
import {
    ALLOWED_DOMAIN,
    hasValidSession,
    signOut,
    startSignIn,
    useUser,
} from "../authentication/auth.js";
import { BUILDINGS, getBuilding } from "../data/buildings.js";
import { fetchBathrooms } from "../../server-api/bathrooms.js";
import { MAX_COMMENT_LENGTH, submitReview } from "../../server-api/reviews.js";
import guestPfp from "../assets/pfp_guest.png";
import "../stylesheets/submit_review.css";

const MAX_RATING = 5;

/*
Purpose: Wraps dropdown icon paths in a shared stroke SVG matching the dashboard sidebar icons.
Parameters:
       children: SVG shapes to draw
Return value:
       type: JSX.Element
       description: the stroke icon SVG
*/
function DropdownIcon({ children }) {
    return (
        <svg
            className="submit-option-icon"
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

// Same 6-accent cycle used by Campus_Map so each building keeps a consistent colour across pages.
const BUILDING_HUES = ["red", "peach", "yellow", "green", "blue", "lavender"];

const BUILDING_ICONS = {
    lb: (
        <DropdownIcon>
            <path d="M3 21h18" />
            <path d="M5 21V7l7-4 7 4v14" />
            <path d="M9 10h2M13 10h2M9 14h2M13 14h2M10 21v-3h4v3" />
        </DropdownIcon>
    ),
    af: (
        <DropdownIcon>
            <path d="M12 3l6 17" />
            <path d="M12 3L6 20" />
            <path d="M7.5 15h9" />
            <circle cx="12" cy="5.5" r="1.5" />
        </DropdownIcon>
    ),
    mr: (
        <DropdownIcon>
            <path d="M3 10l9-6 9 6" />
            <path d="M4 21h16" />
            <path d="M6 10v11M10 10v11M14 10v11M18 10v11" />
        </DropdownIcon>
    ),
    church: (
        <DropdownIcon>
            <path d="M12 2v5M10 4h4" />
            <path d="M5 12l7-5 7 5v9H5v-9z" />
            <path d="M10 21v-5a2 2 0 0 1 4 0v5" />
        </DropdownIcon>
    ),
    jb: (
        <DropdownIcon>
            <path d="M2 6a3 3 0 0 1 3-3h5a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H5a3 3 0 0 0-3 3V6z" />
            <path d="M22 6a3 3 0 0 0-3-3h-5a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h5a3 3 0 0 1 3 3V6z" />
        </DropdownIcon>
    ),
    es: (
        <DropdownIcon>
            <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10z" />
            <path d="M2 21c0-3 1.9-5.4 5-6" />
        </DropdownIcon>
    ),
    fo: (
        <DropdownIcon>
            <circle cx="12" cy="12" r="2" />
            <ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(45 12 12)" />
            <ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(-45 12 12)" />
        </DropdownIcon>
    ),
    eo: (
        <DropdownIcon>
            <path d="M9 3h6" />
            <path d="M10 3v5.5L5.2 17.8A2 2 0 0 0 7 21h10a2 2 0 0 0 1.8-3.2L14 8.5V3" />
            <path d="M7.5 15h9" />
        </DropdownIcon>
    ),
    sm: (
        <DropdownIcon>
            <path d="M2 10l10-5 10 5-10 5-10-5z" />
            <path d="M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5" />
            <path d="M22 10v6" />
        </DropdownIcon>
    ),
    pe: (
        <DropdownIcon>
            <rect x="4" y="3" width="16" height="18" rx="2" />
            <path d="M9 8h1M14 8h1M9 12h1M14 12h1M9 21v-4h6v4" />
        </DropdownIcon>
    ),
    rh: (
        <DropdownIcon>
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M12 8v8M8 12h8" />
        </DropdownIcon>
    ),
    default: (
        <DropdownIcon>
            <rect x="4" y="4" width="16" height="17" rx="2" />
            <path d="M9 9h2M13 9h2M9 13h2M13 13h2M10 21v-4h4v4" />
        </DropdownIcon>
    ),
};

const ROOM_ICON = (
    <DropdownIcon>
        <path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16" />
        <path d="M3 21h18" />
        <path d="M9 7h6" />
        <path d="M15 13h.5" />
    </DropdownIcon>
);

const BUILDING_OPTIONS = Object.entries(BUILDINGS).map(([id, info], idx) => ({
    value: id,
    label: info.code,
    title: info.name,
    ariaLabel: `${info.code} — ${info.name}`,
    icon: BUILDING_ICONS[id] ?? BUILDING_ICONS.default,
    hue: BUILDING_HUES[idx % BUILDING_HUES.length],
}));

const MISSING_CLIENT_ID = "Google sign-in isn't set up yet. Add VITE_GOOGLE_CLIENT_ID to your .env file.";

/*
Purpose: Builds a stable string key that uniquely identifies a comfort room unit row within a building.
Parameters:
       unitRow: normalized bathroom row ({ id, room_code, unit })
Return value:
       type: string
       description: unique option value for the unit dropdown
*/
const unitKeyOf = (unitRow) =>
    Number.isInteger(unitRow.id) && unitRow.id > 0
        ? `id:${unitRow.id}`
        : `rc:${unitRow.room_code}|${unitRow.unit}`;

/*
Purpose: Reads prefill information passed from a bathroom card via router state or URL query parameters.
Parameters:
       location: React Router location object
       searchParams: URLSearchParams from the current URL
Return value:
       type: Object
       description: normalized prefill target and lock status
*/
function extractPrefill(location, searchParams) {
    const statePrefill = location.state?.prefill;
    const rawBuilding = String(statePrefill?.buildingId ?? searchParams.get("building") ?? "")
        .trim()
        .toLowerCase();
    const validBuilding = rawBuilding && getBuilding(rawBuilding) ? rawBuilding : "";
    const hadInvalidBuilding = Boolean(rawBuilding && !validBuilding);

    const rawId = Number(statePrefill?.bathroomId ?? searchParams.get("bathroom"));
    const bathroomId = Number.isInteger(rawId) && rawId > 0 ? rawId : null;
    const roomCode = String(statePrefill?.room_code ?? searchParams.get("room") ?? "").trim();
    const unitName = String(statePrefill?.unit ?? searchParams.get("unit") ?? "").trim();
    const hasUnitTarget = Boolean(bathroomId || (roomCode && unitName));

    const lockedParam = searchParams.get("locked");
    const locked = Boolean(
        validBuilding &&
        hasUnitTarget &&
        (statePrefill?.locked === true || lockedParam === "1" || (statePrefill?.locked !== false && lockedParam !== "0"))
    );

    return {
        buildingId: validBuilding,
        bathroomId,
        roomCode,
        unitName,
        hasUnitTarget,
        locked,
        hadInvalidBuilding,
    };
}

/*
Purpose: Draws one Stephen's Ruby gem SVG icon in either earned (filled) or muted state.
Parameters:
       on: true when the ruby is active/filled
Return value:
       type: JSX.Element
       description: the ruby gem SVG
*/
function RubyGem({ on }) {
    return (
        <svg
            className={`submit-ruby-svg ${on ? "is-on" : "is-off"}`}
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
        >
            <path className="ruby-body" d="M7 3h10l5 6-10 12L2 9z" />
            <path className="ruby-light" d="M7 3h10l-2.5 6h-5z" />
            <path className="ruby-light-soft" d="M7 3 9.5 9H2z" />
            <path className="ruby-shade" d="M17 3l5 6h-7.5zM9.5 9h5L12 21z" />
            <path
                className="ruby-sparkle"
                d="M17.5 2l.7 2.1 2.1.7-2.1.7-.7 2.1-.7-2.1-2.1-.7 2.1-.7z"
            />
        </svg>
    );
}

/*
Purpose: Shows the user's profile picture with a safe fallback to the guest avatar.
Parameters:
       src: profile image URL, if available
Return value:
       type: JSX.Element
       description: avatar image element
*/
function UserAvatar({ src }) {
    const [broken, setBroken] = useState(false);
    const activeSrc = !src || broken ? guestPfp : src;
    return (
        <img
            className="submit-avatar"
            src={activeSrc}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            onError={() => setBroken(true)}
        />
    );
}

/*
Purpose: Account pill matching the Dashboard AccountPill: signs guests in, or opens a sign-out menu for signed-in users and admins.
Parameters:
       user: signed-in Google user, or null for a guest
       isAdmin: true when the viewer is signed in as an admin
       onSignIn: called when a guest clicks the pill
       onSignOut: called when Sign out is chosen from the popover menu
Return value:
       type: JSX.Element
       description: the account pill and its sign-out popover
*/
function SubmitAccountPill({ user, isAdmin, onSignIn, onSignOut }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const wrapRef = useRef(null);

    useEffect(() => {
        if (!menuOpen) return;
        const onKey = (e) => e.key === "Escape" && setMenuOpen(false);
        const onPointer = (e) => !wrapRef.current?.contains(e.target) && setMenuOpen(false);
        window.addEventListener("keydown", onKey);
        document.addEventListener("pointerdown", onPointer);
        return () => {
            window.removeEventListener("keydown", onKey);
            document.removeEventListener("pointerdown", onPointer);
        };
    }, [menuOpen]);

    const signedIn = isAdmin || Boolean(user);
    const label = isAdmin ? "Admin" : user ? user.email : "Guest";
    const hint = signedIn ? "Account menu" : "Sign in with your USC Google account";

    return (
        <div className="submit-account" ref={wrapRef}>
            <button
                type="button"
                className={`submit-pill${isAdmin ? " is-admin" : ""}${signedIn ? " is-signed-in" : ""}`}
                title={hint}
                aria-haspopup={signedIn ? "menu" : undefined}
                aria-expanded={signedIn ? menuOpen : undefined}
                onClick={signedIn ? () => setMenuOpen((o) => !o) : onSignIn}
            >
                <UserAvatar key={isAdmin ? "admin" : user?.picture ?? "none"} src={isAdmin ? undefined : user?.picture} />
                <span className="submit-pill-label">{label}</span>
                <span className="submit-sr-only">
                    {signedIn ? "Signed in. Open account menu." : "Not signed in. Sign in with Google."}
                </span>
            </button>

            {signedIn && menuOpen && (
                <div className="submit-popover" role="menu">
                    <button
                        type="button"
                        role="menuitem"
                        className="submit-popover-btn"
                        style={{ "--hue": "var(--red)" }}
                        autoFocus
                        onClick={() => {
                            setMenuOpen(false);
                            onSignOut();
                        }}
                    >
                        <svg
                            className="submit-popover-icon"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                            focusable="false"
                        >
                            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                            <path d="M16 17l5-5-5-5" />
                            <path d="M21 12H9" />
                        </svg>
                        <span className="submit-popover-label">Sign out</span>
                    </button>
                </div>
            )}
        </div>
    );
}

/*
Purpose: Accessible Catppuccin-themed dropdown listbox that prevents arbitrary text entry.
Parameters:
       labelId: DOM id of the associated field label
       value: currently selected option value
       options: array of { value, label, icon, hue, title, ariaLabel } choices
       placeholder: text shown when value does not match an option
       disabled: disables opening or changing the dropdown
       locked: true when prefilled from a comfort room card and fixed for this submission
       accent: Catppuccin accent variable name ("blue", "peach", etc.)
       variant: "sidebar" (colored acronym pills like the sidebar buttons) or "unit" (icon before unit label)
       fallbackIcon: optional icon shown when locked before options finish loading
       fallbackHue: optional hue used alongside fallbackIcon
       onChange: callback invoked with the newly chosen option value
Return value:
       type: JSX.Element
       description: the custom dropdown button and listbox menu
*/
function SelectDropdown({
    labelId,
    value,
    options,
    placeholder,
    disabled = false,
    locked = false,
    accent = "blue",
    variant = "unit",
    fallbackIcon = null,
    fallbackHue = null,
    onChange,
}) {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef(null);
    const isOpen = open && !disabled;

    useEffect(() => {
        if (!isOpen) return;
        /*
        Purpose: Closes the dropdown menu when clicking outside of it.
        Parameters:
               e: pointerdown event
        Return value:
               type: void
               description: NULL
        */
        const onPointer = (e) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
        };
        /*
        Purpose: Closes the dropdown menu when Escape is pressed.
        Parameters:
               e: keydown event
        Return value:
               type: void
               description: NULL
        */
        const onKey = (e) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("pointerdown", onPointer);
        window.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("pointerdown", onPointer);
            window.removeEventListener("keydown", onKey);
        };
    }, [isOpen]);

    const selectedOption = options.find((o) => o.value === value) ?? null;
    const displayText = selectedOption ? selectedOption.label : placeholder;
    const displayIcon = selectedOption?.icon ?? (locked ? fallbackIcon : null);
    const activeHue = selectedOption?.hue ?? (locked && fallbackHue ? fallbackHue : accent);
    const isPlaceholder = !selectedOption && !locked;
    const isSidebar = variant === "sidebar";

    return (
        <div
            className={`submit-dropdown${isOpen ? " is-open" : ""}`}
            ref={wrapRef}
            style={{ "--hue": `var(--${activeHue})` }}
        >
            <button
                type="button"
                className={`submit-select-btn${isPlaceholder ? " is-placeholder" : ""}${locked ? " is-locked" : ""}${isSidebar && selectedOption ? " is-sidebar-selected" : ""}`}
                style={{ "--hue": `var(--${activeHue})` }}
                title={selectedOption?.title}
                aria-labelledby={labelId}
                aria-haspopup="listbox"
                aria-expanded={disabled ? undefined : isOpen}
                disabled={disabled}
                onClick={() => !disabled && setOpen((o) => !o)}
            >
                <span className="submit-select-value">
                    {displayIcon && (
                        <span className="submit-select-leading-icon" aria-hidden="true">
                            {displayIcon}
                        </span>
                    )}
                    <span className="submit-select-text">{displayText}</span>
                </span>
                <span className={`submit-select-icon${isOpen ? " is-open" : ""}`} aria-hidden="true">
                    {locked ? (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="4" y="11" width="16" height="10" rx="2" />
                            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                        </svg>
                    ) : (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M6 9l6 6 6-6" />
                        </svg>
                    )}
                </span>
            </button>

            {isOpen && (
                <ul
                    className={`submit-select-menu${isSidebar ? " is-sidebar" : ""}`}
                    role="listbox"
                    aria-labelledby={labelId}
                >
                    {options.map((opt) => {
                        const selected = opt.value === value;
                        const optionHue = opt.hue ?? accent;
                        return (
                            <li key={opt.value} role="presentation">
                                <button
                                    type="button"
                                    role="option"
                                    aria-selected={selected}
                                    aria-label={opt.ariaLabel}
                                    title={opt.title}
                                    className={`submit-select-option${selected ? " is-selected" : ""}${isSidebar ? " is-sidebar" : ""}`}
                                    style={{ "--hue": `var(--${optionHue})` }}
                                    onClick={() => {
                                        onChange(opt.value);
                                        setOpen(false);
                                    }}
                                >
                                    {opt.icon && (
                                        <span className="submit-option-icon-wrap" aria-hidden="true">
                                            {opt.icon}
                                        </span>
                                    )}
                                    <span className="submit-option-label">{opt.label}</span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}

/*
Purpose: Accessible pill-button radiogroup for choosing which stall/fixture inside the chosen comfort room to review.
Parameters:
       labelId: DOM id of the associated field label
       options: array of { value, label } stall choices for the chosen room
       value: currently selected stall key
       disabled: disables changing the stall
       locked: true when prefilled from a bathroom card and fixed for this submission
       fallbackOption: optional { label } shown while a locked prefill is loading
       onChange: callback invoked with the chosen stall key
Return value:
       type: JSX.Element
       description: the stall pill selector
*/
function StallPicker({
    labelId,
    options,
    value,
    disabled = false,
    locked = false,
    fallbackOption = null,
    onChange,
}) {
    const btnRefs = useRef([]);

    if (locked) {
        const active = options.find((opt) => opt.value === value) ?? fallbackOption;
        if (!active) return null;
        return (
            <div className="submit-stall-group" role="radiogroup" aria-labelledby={labelId}>
                <button
                    type="button"
                    role="radio"
                    aria-checked="true"
                    className="submit-stall-pill is-selected is-locked"
                    disabled
                >
                    <span className="submit-stall-label">{active.label}</span>
                    <span className="submit-stall-lock" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="4" y="11" width="16" height="10" rx="2" />
                            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                        </svg>
                    </span>
                </button>
            </div>
        );
    }

    const handleKeyDown = (e, idx) => {
        if (disabled || options.length === 0) return;
        let nextIdx = -1;
        if (e.key === "ArrowRight" || e.key === "ArrowDown") {
            nextIdx = (idx + 1) % options.length;
        } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
            nextIdx = (idx - 1 + options.length) % options.length;
        }
        if (nextIdx !== -1) {
            e.preventDefault();
            onChange(options[nextIdx].value);
            btnRefs.current[nextIdx]?.focus();
        }
    };

    return (
        <div className="submit-stall-group" role="radiogroup" aria-labelledby={labelId}>
            {options.map((opt, idx) => {
                const selected = opt.value === value;
                return (
                    <button
                        key={opt.value}
                        ref={(el) => {
                            btnRefs.current[idx] = el;
                        }}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`submit-stall-pill${selected ? " is-selected" : ""}`}
                        disabled={disabled}
                        onClick={() => onChange(opt.value)}
                        onKeyDown={(e) => handleKeyDown(e, idx)}
                    >
                        <span className="submit-stall-label">{opt.label}</span>
                    </button>
                );
            })}
        </div>
    );
}

/*
Purpose: Interactive 1-to-5 Stephen's Rubies rating selector with mouse hover preview and keyboard arrow support.
Parameters:
       labelId: DOM id of the associated rating label
       value: selected rating (0 when none chosen yet, or 1..5)
       disabled: disables rating changes while submitting
       onChange: callback invoked with the chosen rating (1..5)
Return value:
       type: JSX.Element
       description: the interactive ruby rating control
*/
function RubyRatingInput({ labelId, value, disabled = false, onChange }) {
    const [hovered, setHovered] = useState(0);
    const activeRating = hovered || value;

    /*
    Purpose: Moves the selected ruby rating with Left/Right/Up/Down arrow keys.
    Parameters:
           e: keydown event
           current: rating number of the focused button (1..5)
    Return value:
           type: void
           description: NULL
    */
    const handleKeyDown = (e, current) => {
        if (disabled) return;
        if (e.key === "ArrowRight" || e.key === "ArrowUp") {
            e.preventDefault();
            onChange(Math.min(MAX_RATING, (value || current) + 1));
        } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
            e.preventDefault();
            onChange(Math.max(1, (value || current) - 1));
        }
    };

    return (
        <div className="submit-rubies-box" data-rating={activeRating}>
            <div
                className="submit-rubies-group"
                role="radiogroup"
                aria-labelledby={labelId}
                onMouseLeave={() => setHovered(0)}
            >
                {Array.from({ length: MAX_RATING }, (_, idx) => {
                    const score = idx + 1;
                    const checked = value === score;
                    const isLit = score <= activeRating;
                    return (
                        <button
                            key={score}
                            type="button"
                            role="radio"
                            aria-checked={checked}
                            aria-label={`${score} out of ${MAX_RATING} Rubies`}
                            className={`submit-ruby-btn${isLit ? " is-lit" : ""}`}
                            style={{ "--i": idx }}
                            disabled={disabled}
                            onMouseEnter={() => !disabled && setHovered(score)}
                            onClick={() => onChange(score)}
                            onKeyDown={(e) => handleKeyDown(e, score)}
                        >
                            <RubyGem on={isLit} />
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

/*
Purpose: Inner Submit Review workspace keyed to the current route query so prefilled and manual flows initialize cleanly.
Parameters:
       initialPrefill: parsed prefill object from router state and URL search parameters
Return value:
       type: JSX.Element
       description: the Submit Review page content
*/
function SubmitReviewView({ initialPrefill }) {
    const navigate = useNavigate();
    const location = useLocation();

    const user = useUser();
    const adminEmail = getAdmin(); // a signed-in admin can submit without a Google account
    const sessionValid = Boolean(adminEmail) || hasValidSession(user);
    const homePath = adminEmail ? "/admin" : "/student";

    const buildingLabelId = useId();
    const roomLabelId = useId();
    const stallLabelId = useId();
    const ratingLabelId = useId();
    const commentId = useId();

    const pendingPrefillRef = useRef(
        initialPrefill.buildingId && initialPrefill.hasUnitTarget ? initialPrefill : null
    );

    const [buildingId, setBuildingId] = useState(initialPrefill.buildingId);
    const [units, setUnits] = useState([]);
    const [unitsStatus, setUnitsStatus] = useState(initialPrefill.buildingId ? "loading" : "idle");
    const [unitsError, setUnitsError] = useState("");
    const [fetchAttempt, setFetchAttempt] = useState(0);

    const [selectedRoomCode, setSelectedRoomCode] = useState("");
    const [selectedUnitKey, setSelectedUnitKey] = useState("");
    const [isLocked, setIsLocked] = useState(initialPrefill.locked);

    const [rating, setRating] = useState(0);
    const [comment, setComment] = useState("");

    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState(
        initialPrefill.hadInvalidBuilding
            ? "We couldn't find that building. Please select a valid campus building below."
            : ""
    );
    const [authError, setAuthError] = useState("");
    const [needsReauth, setNeedsReauth] = useState(false);
    const [submittedReview, setSubmittedReview] = useState(null);

    // Load comfort room units dynamically whenever the selected building changes.
    useEffect(() => {
        if (!buildingId) return;

        const controller = new AbortController();

        fetchBathrooms(buildingId, { signal: controller.signal })
            .then((data) => {
                setUnits(data);
                setUnitsStatus("ready");

                const prefill = pendingPrefillRef.current;
                if (prefill && prefill.buildingId === buildingId && prefill.hasUnitTarget) {
                    pendingPrefillRef.current = null;
                    const matched = data.find((u) => {
                        if (prefill.bathroomId) {
                            if (u.id !== prefill.bathroomId) return false;
                            if (prefill.roomCode && u.room_code !== prefill.roomCode) return false;
                            if (prefill.unitName && u.unit !== prefill.unitName) return false;
                            return true;
                        }
                        return u.room_code === prefill.roomCode && u.unit === prefill.unitName;
                    });

                    if (matched) {
                        setSelectedRoomCode(matched.room_code);
                        setSelectedUnitKey(unitKeyOf(matched));
                        setIsLocked(Boolean(prefill.locked));
                    } else {
                        setSelectedRoomCode("");
                        setSelectedUnitKey("");
                        setIsLocked(false);
                        setError(
                            "The prefilled comfort room unit could not be found in this building. Please select an available unit."
                        );
                    }
                }
            })
            .catch((err) => {
                if (err.name === "AbortError") return;
                setUnits([]);
                setUnitsStatus("error");
                setUnitsError(err.message || "Could not load comfort room units.");
            });

        return () => controller.abort();
    }, [buildingId, fetchAttempt]);

    const selectedBuilding = getBuilding(buildingId);

    const roomDropdownOptions = useMemo(() => {
        const seen = new Set();
        const rooms = [];
        for (const u of units) {
            if (u.room_code && !seen.has(u.room_code)) {
                seen.add(u.room_code);
                rooms.push(u.room_code);
            }
        }
        rooms.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
        return rooms.map((roomCode) => ({
            value: roomCode,
            label: roomCode,
            icon: ROOM_ICON,
            hue: "peach",
        }));
    }, [units]);

    const stallOptions = useMemo(() => {
        if (!selectedRoomCode) return [];
        return units
            .filter((u) => u.room_code === selectedRoomCode)
            .map((u) => ({
                value: unitKeyOf(u),
                label: u.unit,
            }));
    }, [units, selectedRoomCode]);

    const selectedUnit = useMemo(
        () => units.find((u) => unitKeyOf(u) === selectedUnitKey) ?? null,
        [units, selectedUnitKey]
    );

    /*
    Purpose: Navigates back to the previous page, or to the student campus map when opened directly.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const goBack = () => {
        if (window.history.state?.idx > 0) {
            navigate(-1);
        } else if (buildingId) {
            navigate(`/building/${buildingId}`);
        } else {
            navigate(homePath);
        }
    };

    /*
    Purpose: Starts Google OAuth sign-in, preserving the current Submit Review URL and any prefilled parameters.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleGoogleSignIn = () => {
        const returnTo = `${location.pathname}${location.search}`;
        const { ok } = startSignIn(returnTo);
        setAuthError(ok ? "" : MISSING_CLIENT_ID);
        if (ok) setNeedsReauth(false);
    };

    /*
    Purpose: Updates the selected building in manual mode and resets any previously selected comfort room unit.
    Parameters:
           nextBuildingId: chosen building id (e.g. "lb")
    Return value:
           type: void
           description: NULL
    */
    const handleBuildingChange = useCallback(
        (nextBuildingId) => {
            if (isLocked || nextBuildingId === buildingId) return;
            pendingPrefillRef.current = null;
            setBuildingId(nextBuildingId);
            setSelectedRoomCode("");
            setSelectedUnitKey("");
            setUnits([]);
            setUnitsError("");
            setUnitsStatus(nextBuildingId ? "loading" : "idle");
            setError("");
        },
        [buildingId, isLocked]
    );

    /*
    Purpose: Updates the selected comfort room code and resets (or auto-picks when unique) the stall choice.
    Parameters:
           nextRoomCode: chosen room code from the Comfort Room Unit dropdown (e.g. "LB112")
    Return value:
           type: void
           description: NULL
    */
    const handleRoomChange = useCallback(
        (nextRoomCode) => {
            if (isLocked || nextRoomCode === selectedRoomCode) return;
            setSelectedRoomCode(nextRoomCode);
            const matchingStalls = units.filter((u) => u.room_code === nextRoomCode);
            setSelectedUnitKey(matchingStalls.length === 1 ? unitKeyOf(matchingStalls[0]) : "");
            setError("");
        },
        [isLocked, selectedRoomCode, units]
    );

    /*
    Purpose: Updates the selected stall in manual mode.
    Parameters:
           nextUnitKey: chosen stall key from the stall pills
    Return value:
           type: void
           description: NULL
    */
    const handleUnitChange = useCallback(
        (nextUnitKey) => {
            if (isLocked) return;
            setSelectedUnitKey(nextUnitKey);
            setError("");
        },
        [isLocked]
    );

    /*
    Purpose: Retries loading comfort room units for the selected building after a network error.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleRetryUnits = () => {
        if (!buildingId) return;
        setUnitsError("");
        setUnitsStatus("loading");
        setFetchAttempt((n) => n + 1);
    };

    /*
    Purpose: Resets the form after a successful submission so the student can submit another review.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleResetForAnother = () => {
        setSubmittedReview(null);
        setRating(0);
        setComment("");
        setError("");
        setIsLocked(false);
        setSelectedRoomCode("");
        setSelectedUnitKey("");
        if (location.search) {
            navigate("/reviews/submit", { replace: true });
        }
    };

    /*
    Purpose: Validates the review fields and submits the review to the backend API.
    Parameters:
           e: form submit event
    Return value:
           type: Promise<void>
           description: resolves once submission finishes or displays an error
    */
    async function handleSubmit(e) {
        e.preventDefault();
        if (submitting) return;
        setError("");
        setAuthError("");

        if (!sessionValid) {
            setNeedsReauth(true);
            setError(`Please sign in with your @${ALLOWED_DOMAIN} Google account before submitting.`);
            return;
        }

        if (!selectedBuilding) {
            setError("Please select a campus building.");
            return;
        }

        if (unitsStatus !== "ready" || !selectedRoomCode) {
            setError("Please select a comfort room unit for this building.");
            return;
        }

        if (!selectedUnit) {
            setError("Please select a stall for this comfort room.");
            return;
        }

        if (!Number.isInteger(rating) || rating < 1 || rating > MAX_RATING) {
            setError("Please select a Stephen's Rubies rating from 1 to 5.");
            return;
        }

        const trimmedComment = comment.trim();
        if (!trimmedComment) {
            setError("Please enter a short review message describing the comfort room.");
            return;
        }
        if (trimmedComment.length > MAX_COMMENT_LENGTH) {
            setError(`Review message must be ${MAX_COMMENT_LENGTH} characters or fewer.`);
            return;
        }

        setSubmitting(true);
        const result = await submitReview({
            building: selectedBuilding.code,
            bathroomId: selectedUnit.id,
            room_code: selectedUnit.room_code,
            unit: selectedUnit.unit,
            rating,
            comment: trimmedComment,
            idToken: adminEmail ? getAdminToken() : user.idToken,
        });

        if (!result.ok) {
            if (result.status === 401 && adminEmail) {
                // The admin session ended (for example the server restarted): clear it so the page asks for a sign-in again
                signOutAdmin();
                setError("Your admin session has expired. Please sign in again.");
                setSubmitting(false);
                return;
            }
            if (result.status === 401) {
                setNeedsReauth(true);
            }
            setError(result.error);
            setSubmitting(false);
            return;
        }

        setNeedsReauth(false);
        setSubmittedReview({
            ...result.review,
            buildingId,
            buildingName: selectedBuilding.name,
        });
        setSubmitting(false);
    }

    let roomPlaceholder = "Select a building first";
    if (buildingId) {
        if (unitsStatus === "loading") {
            roomPlaceholder =
                isLocked && initialPrefill.roomCode
                    ? initialPrefill.roomCode
                    : "Loading comfort room units…";
        } else if (unitsStatus === "error") {
            roomPlaceholder = "Could not load comfort room units";
        } else if (roomDropdownOptions.length === 0) {
            roomPlaceholder = "No comfort room units available yet";
        } else {
            roomPlaceholder = "Select a comfort room unit…";
        }
    }

    const roomDropdownDisabled =
        submitting ||
        isLocked ||
        !buildingId ||
        unitsStatus !== "ready" ||
        roomDropdownOptions.length === 0;

    const lockedStallFallback =
        isLocked && initialPrefill.unitName
            ? { label: initialPrefill.unitName }
            : null;

    const showStallPicker =
        (unitsStatus === "ready" && Boolean(selectedRoomCode) && stallOptions.length > 0) ||
        Boolean(lockedStallFallback);

    const canSubmit =
        Boolean(user && sessionValid) &&
        Boolean(selectedBuilding) &&
        unitsStatus === "ready" &&
        Boolean(selectedUnit) &&
        rating >= 1 &&
        rating <= MAX_RATING &&
        comment.trim().length > 0 &&
        comment.length <= MAX_COMMENT_LENGTH &&
        !submitting;

    const prefillPreviewText =
        selectedBuilding && (selectedUnit || (initialPrefill.roomCode && initialPrefill.unitName))
            ? `${selectedBuilding.code} · ${
                  selectedUnit
                      ? `${selectedUnit.room_code} — ${selectedUnit.unit}`
                      : `${initialPrefill.roomCode} — ${initialPrefill.unitName}`
              }`
            : null;

    const handleAccountSignOut = () => {
        if (adminEmail) {
            signOutAdmin();
            navigate("/", { replace: true });
        } else {
            signOut();
            setSubmittedReview(null);
        }
    };

    return (
        <main className="submit-page">
            <div className="submit-topbar">
                <button type="button" className="submit-back-btn" onClick={goBack} aria-label="Back">
                    <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        focusable="false"
                    >
                        <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                </button>

                <SubmitAccountPill
                    user={user}
                    isAdmin={Boolean(adminEmail)}
                    onSignIn={handleGoogleSignIn}
                    onSignOut={handleAccountSignOut}
                />
            </div>

            <section className="submit-card" aria-labelledby="submit-review-heading">
                <header className="submit-header">
                    <h1 id="submit-review-heading" className="submit-title">Submit a Review</h1>
                    <p className="submit-subtitle">
                        We&apos;d like to hear from you.
                    </p>
                </header>

                {!sessionValid ? (
                    <div className="submit-gate">
                        <h2 className="submit-gate-title">
                            {user ? "Verify your USC Google session" : "Sign in with your USC Google account"}
                        </h2>
                        <p className="submit-gate-text">
                            {user
                                ? `Your previous Google session for ${user.email} has expired. Sign in again with your @${ALLOWED_DOMAIN} account so we can verify your review.`
                                : `Only verified University of San Carlos (@${ALLOWED_DOMAIN}) Google accounts can submit comfort room reviews.`}
                        </p>

                        {prefillPreviewText && (
                            <div className="submit-prefill-summary">
                                <span>Selected comfort room:</span>
                                <strong>{prefillPreviewText}</strong>
                            </div>
                        )}

                        {authError && (
                            <div className="submit-alert" role="alert">
                                <span>{authError}</span>
                            </div>
                        )}

                        <div className="submit-actions">
                            <button type="button" className="submit-btn" onClick={goBack}>
                                Back
                            </button>
                            <button type="button" className="submit-btn is-auth" onClick={handleGoogleSignIn}>
                                {user ? "Continue with Google" : "Sign in with Google"}
                            </button>
                        </div>
                    </div>
                ) : submittedReview ? (
                    <div className="submit-success" role="status" aria-live="polite">
                        <div className="submit-success-banner">
                            <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.4"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <path d="M20 6L9 17l-5-5" />
                            </svg>
                            <h2 className="submit-success-title">Review submitted!</h2>
                        </div>

                        <div className="submit-summary-card">
                            <div className="submit-summary-meta">
                                <div>
                                    <p className="submit-summary-place">
                                        <span className="submit-summary-place-icon" aria-hidden="true">
                                            {ROOM_ICON}
                                        </span>
                                        <span>{submittedReview.room_code} — {submittedReview.unit}</span>
                                    </p>
                                    <p className="submit-summary-sub">
                                        {submittedReview.buildingName} ({submittedReview.building}) · {submittedReview.user_email}
                                    </p>
                                </div>
                                <div
                                    className="submit-summary-rubies"
                                    data-rating={submittedReview.rating}
                                    role="img"
                                    aria-label={`Rated ${submittedReview.rating} out of ${MAX_RATING} Rubies`}
                                >
                                    {Array.from({ length: MAX_RATING }, (_, i) => (
                                        <span key={i} className="submit-summary-ruby" style={{ "--i": i }}>
                                            <RubyGem on={i < submittedReview.rating} />
                                        </span>
                                    ))}
                                </div>
                            </div>
                            <p className="submit-summary-comment">{submittedReview.comment}</p>
                            <p className="submit-summary-sub">
                                {submittedReview.status === "accepted"
                                    ? "Your review is published on the User Reviews page."
                                    : "Your review will appear on the User Reviews page once an admin approves it."}
                            </p>
                        </div>

                        <div className="submit-actions">
                            <Link className="submit-btn" to={homePath}>
                                Campus Map
                            </Link>
                            {submittedReview.buildingId && (
                                <Link className="submit-btn" to={`/building/${submittedReview.buildingId}`}>
                                    Back to {submittedReview.building}
                                </Link>
                            )}
                            <button
                                type="button"
                                className="submit-btn is-success"
                                onClick={handleResetForAnother}
                            >
                                Submit Another Review
                            </button>
                        </div>
                    </div>
                ) : (
                    <form className="submit-form" onSubmit={handleSubmit} noValidate>
                        <div className="submit-row">
                            <div className="submit-field">
                                <div className="submit-label-row">
                                    <span id={buildingLabelId} className="submit-label">Building</span>
                                    {isLocked && <span className="submit-badge">Prefilled</span>}
                                </div>
                                <SelectDropdown
                                    labelId={buildingLabelId}
                                    value={buildingId}
                                    options={BUILDING_OPTIONS}
                                    placeholder="Select a building…"
                                    disabled={submitting || isLocked}
                                    locked={isLocked}
                                    accent="blue"
                                    variant="sidebar"
                                    onChange={handleBuildingChange}
                                />
                            </div>

                            <div className="submit-field">
                                <div className="submit-label-row">
                                    <span id={roomLabelId} className="submit-label">Comfort Room Unit</span>
                                    {isLocked && <span className="submit-badge">Prefilled</span>}
                                </div>
                                <SelectDropdown
                                    labelId={roomLabelId}
                                    value={selectedRoomCode}
                                    options={roomDropdownOptions}
                                    placeholder={roomPlaceholder}
                                    disabled={roomDropdownDisabled}
                                    locked={isLocked}
                                    accent="peach"
                                    variant="unit"
                                    fallbackIcon={isLocked && initialPrefill.roomCode ? ROOM_ICON : null}
                                    fallbackHue={isLocked && initialPrefill.roomCode ? "peach" : null}
                                    onChange={handleRoomChange}
                                />
                                {unitsStatus === "error" && (
                                    <div className="submit-inline-retry" role="alert">
                                        <span>{unitsError}</span>
                                        <button
                                            type="button"
                                            className="submit-retry-btn"
                                            onClick={handleRetryUnits}
                                        >
                                            Retry
                                        </button>
                                    </div>
                                )}
                                {buildingId && unitsStatus === "ready" && roomDropdownOptions.length === 0 && (
                                    <p className="submit-hint">
                                        No comfort room units have been added for {selectedBuilding?.code} yet. Choose another building to continue.
                                    </p>
                                )}
                            </div>
                        </div>

                        {showStallPicker && (
                            <div className="submit-field">
                                <div className="submit-label-row">
                                    <span id={stallLabelId} className="submit-label">Stall</span>
                                    {isLocked ? (
                                        <span className="submit-badge">Prefilled</span>
                                    ) : (
                                        <span className="submit-stall-hint">
                                            Choose which stall in {selectedRoomCode}
                                        </span>
                                    )}
                                </div>
                                <StallPicker
                                    labelId={stallLabelId}
                                    options={stallOptions}
                                    value={selectedUnitKey}
                                    disabled={submitting || isLocked}
                                    locked={isLocked}
                                    fallbackOption={lockedStallFallback}
                                    onChange={handleUnitChange}
                                />
                            </div>
                        )}

                        <div className="submit-field">
                            <div className="submit-label-row">
                                <span id={ratingLabelId} className="submit-label">Stephen&apos;s Rubies Rating</span>
                            </div>
                            <RubyRatingInput
                                labelId={ratingLabelId}
                                value={rating}
                                disabled={submitting}
                                onChange={(next) => {
                                    setRating(next);
                                    setError("");
                                }}
                            />
                        </div>

                        <div className="submit-field">
                            <div className="submit-label-row">
                                <label htmlFor={commentId} className="submit-label">
                                    Short Description / Review Message
                                </label>
                                <span
                                    className={`submit-char-count${
                                        comment.length >= MAX_COMMENT_LENGTH - 20 ? " is-near-limit" : ""
                                    }`}
                                >
                                    {comment.length}/{MAX_COMMENT_LENGTH}
                                </span>
                            </div>
                            <textarea
                                id={commentId}
                                className="submit-textarea"
                                placeholder="Share your experience with us…"
                                maxLength={MAX_COMMENT_LENGTH}
                                value={comment}
                                disabled={submitting}
                                autoFocus={isLocked}
                                onChange={(e) => {
                                    setComment(e.target.value);
                                    if (error) setError("");
                                }}
                                required
                            />
                        </div>

                        {(error || authError) && (
                            <div className="submit-alert" role="alert" aria-live="polite">
                                <span>{authError || error}</span>
                                {needsReauth && (
                                    <button
                                        type="button"
                                        className="submit-retry-btn"
                                        onClick={handleGoogleSignIn}
                                    >
                                        Sign in again
                                    </button>
                                )}
                            </div>
                        )}

                        <div className="submit-actions">
                            <button
                                type="button"
                                className="submit-btn"
                                disabled={submitting}
                                onClick={goBack}
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                className="submit-btn is-primary"
                                disabled={!canSubmit}
                            >
                                {submitting ? (
                                    <span className="submit-dots" role="status" aria-label="Submitting review">
                                        <span /><span /><span />
                                    </span>
                                ) : (
                                    "Submit Review"
                                )}
                            </button>
                        </div>
                    </form>
                )}
            </section>
        </main>
    );
}

/*
Purpose: Route-level entry point for /reviews/submit that parses route prefill state and mounts SubmitReviewView.
Parameters: NULL
Return value:
       type: JSX.Element
       description: the Submit Review page
*/
function Submit_Review() {
    const location = useLocation();
    const [searchParams] = useSearchParams();
    const initialPrefill = useMemo(
        () => extractPrefill(location, searchParams),
        [location, searchParams]
    );

    return (
        <SubmitReviewView
            key={`${location.pathname}${location.search}`}
            initialPrefill={initialPrefill}
        />
    );
}

export default Submit_Review;