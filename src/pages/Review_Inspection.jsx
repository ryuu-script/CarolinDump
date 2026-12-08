/*
Purpose: Admin-only Review Inspection page: lists every submitted review with Sort and building Filter menus, and lets admins accept a review (publish it) or reject it (hide it) with reasons that are emailed to the reviewer.
Dependencies:
         JSX: NULL
         CSS: stylesheets/user_reviews.css, stylesheets/review_inspection.css
         JS: server-api/review_inspection.js, data/buildings.js
*/

// imports
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    REJECT_NOTE_MAX_LENGTH,
    acceptReview,
    fetchAdminReviews,
    rejectReview,
} from "../../server-api/review_inspection.js";
import { BUILDINGS, getBuilding } from "../data/buildings.js";
import "../stylesheets/user_reviews.css";
import "../stylesheets/review_inspection.css";

const MAX_RATING = 5;

// Dropdown options for sorting reviews; default is "newest" (Date: Newest first)
const SORT_OPTIONS = [
    { value: "newest", label: "Date: Newest first" },
    { value: "oldest", label: "Date: Oldest first" },
];

// Reasons the admin can tick when rejecting a review. They are emailed to the reviewer.
const REJECT_REASONS = [
    "Inappropriate or offensive language",
    "Not about this comfort room",
    "Spam or duplicate review",
    "Contains personal information",
    "Rating does not match the comment",
];

/*
Purpose: Converts a review date string into a numeric timestamp (milliseconds) for sorting and formatting.
Parameters:
       dateValue: ISO or date string from the review record
Return value:
       type: number
       description: epoch milliseconds, or 0 if the date cannot be parsed
*/
function parseReviewTimestamp(dateValue) {
    if (!dateValue) return 0;
    const normalized =
        typeof dateValue === "string" && !dateValue.includes("T")
            ? dateValue.replace(" ", "T")
            : dateValue;
    const time = new Date(normalized).getTime();
    return Number.isFinite(time) ? time : 0;
}

/*
Purpose: Formats a review submission timestamp into a readable date string (e.g. "Nov 17, 2026").
Parameters:
       dateValue: ISO or date string
Return value:
       type: string
       description: formatted date label
*/
function formatReviewDate(dateValue) {
    const timestamp = parseReviewTimestamp(dateValue);
    if (!timestamp) return "Unknown date";
    return new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
    }).format(new Date(timestamp));
}

// Helper for sorting by date: places the newer review before the older review.
// If two reviews have the exact same timestamp, higher review IDs come first.
function compareNewestFirst(a, b) {
    const timeDiff = parseReviewTimestamp(b.created_at) - parseReviewTimestamp(a.created_at);
    if (timeDiff !== 0) return timeDiff;
    return (Number(b.id) || 0) - (Number(a.id) || 0);
}

/*
Purpose: Draws one Stephen's Ruby gem SVG icon in either earned (filled) or muted state.
Parameters:
       on: true when the ruby is active/filled
Return value:
       type: JSX.Element
       description: the ruby gem SVG
*/
function RubyGem({ on, index = 0 }) {
    return (
        <svg
            className={`reviews-ruby ${on ? "is-on" : "is-off"}`}
            style={{ "--i": index }}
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
Purpose: Dialog where the admin picks why a review is rejected; the reasons are emailed to the reviewer.
Parameters:
       review: the review being rejected
       onConfirm: async function called with { reasons, note }; resolves to { ok: true } or { ok: false, error }
       onClose: called when the dialog is dismissed
Return value:
       type: JSX.Element
       description: the reject dialog
*/
function RejectDialog({ review, onConfirm, onClose }) {
    const titleId = useId();
    const firstRef = useRef(null);
    const busyRef = useRef(false);
    const [reasons, setReasons] = useState(() => new Set());
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        const previous = document.activeElement;
        firstRef.current?.focus();
        /*
        Purpose: Closes the dialog when Escape is pressed, unless the email is being sent.
        Parameters:
               e: keydown event
        Return value:
               type: void
               description: NULL
        */
        const onKey = (e) => e.key === "Escape" && !busyRef.current && onClose();
        window.addEventListener("keydown", onKey);
        return () => {
            window.removeEventListener("keydown", onKey);
            previous?.focus?.(); // put focus back on the Reject button
        };
    }, [onClose]);

    /*
    Purpose: Ticks or unticks one reject reason.
    Parameters:
           reason: the reason text
    Return value:
           type: void
           description: NULL
    */
    const toggleReason = (reason) => {
        setReasons((prev) => {
            const next = new Set(prev);
            if (next.has(reason)) next.delete(reason);
            else next.add(reason);
            return next;
        });
    };

    const canSend = !busy && (reasons.size > 0 || note.trim().length > 0);

    /*
    Purpose: Sends the reject request and shows the error in the dialog if it fails.
    Parameters:
           e: form submit event
    Return value:
           type: Promise<void>
           description: resolves when the request is finished
    */
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!canSend) return;
        busyRef.current = true;
        setBusy(true);
        setError("");
        const result = await onConfirm({
            reasons: REJECT_REASONS.filter((reason) => reasons.has(reason)),
            note: note.trim(),
        });
        if (!result.ok) {
            setError(result.error);
            busyRef.current = false;
            setBusy(false);
        }
    };

    return (
        <div className="inspect-modal-backdrop" onClick={busy ? undefined : onClose}>
            <form
                className="inspect-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                onClick={(e) => e.stopPropagation()}
                onSubmit={handleSubmit}
            >
                <h2 id={titleId} className="inspect-modal-title">Reject this review?</h2>
                <p className="inspect-modal-text">
                    {review.user_email} will get an email through Gmail with the reasons below,
                    and the review will be hidden from the site.
                </p>

                <fieldset className="inspect-reasons" disabled={busy}>
                    <legend className="inspect-reasons-legend">Reasons</legend>
                    {REJECT_REASONS.map((reason, index) => (
                        <label key={reason} className="inspect-check">
                            <input
                                type="checkbox"
                                ref={index === 0 ? firstRef : undefined}
                                checked={reasons.has(reason)}
                                onChange={() => toggleReason(reason)}
                            />
                            <span>{reason}</span>
                        </label>
                    ))}
                </fieldset>

                <label className="inspect-note">
                    <span className="inspect-reasons-legend">Additional note (optional)</span>
                    <textarea
                        value={note}
                        maxLength={REJECT_NOTE_MAX_LENGTH}
                        rows={3}
                        disabled={busy}
                        onChange={(e) => setNote(e.target.value)}
                    />
                </label>

                {error && <p className="inspect-modal-error" role="alert">{error}</p>}

                <div className="inspect-modal-actions">
                    <button type="submit" className="inspect-modal-button is-danger" disabled={!canSend}>
                        {busy ? "Sending…" : "Send email & reject"}
                    </button>
                    <button type="button" className="inspect-modal-button" onClick={onClose} disabled={busy}>
                        Cancel
                    </button>
                </div>
            </form>
        </div>
    );
}

/*
Purpose: Renders the Review Inspection page with a Back button, Sort and Filter menus, and the list of submitted reviews with Accept and Reject buttons.
Parameters: NULL
Return value:
       type: JSX.Element
       description: the Review Inspection page
*/
function Review_Inspection() {
    const navigate = useNavigate();

    const [reviews, setReviews] = useState([]);
    const [status, setStatus] = useState("loading");
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);

    // Default sort order is "newest" (Date: Newest first)
    const [sortBy, setSortBy] = useState("newest");
    // Building codes ticked in the Filter menu. Nothing ticked means every building is shown.
    const [selectedBuildings, setSelectedBuildings] = useState(() => new Set());
    const [openMenu, setOpenMenu] = useState(null); // null, "sort" or "filter"
    const sortRef = useRef(null);
    const filterRef = useRef(null);

    const [busyId, setBusyId] = useState(null); // review being accepted right now
    const [actionError, setActionError] = useState("");
    const [rejectTarget, setRejectTarget] = useState(null);

    // Load every review from the API
    useEffect(() => {
        const controller = new AbortController();

        setStatus("loading");
        setError("");

        fetchAdminReviews({ signal: controller.signal })
            .then((rows) => {
                setReviews(
                    rows.map((row) => {
                        const buildingId = String(row.building ?? "").toLowerCase();
                        const email = String(row.user_email ?? "").trim();
                        return {
                            id: row.id,
                            user_email: email,
                            reviewer_name: email.split("@")[0] || "Anonymous",
                            rating: Math.min(MAX_RATING, Math.max(1, Math.round(Number(row.rating)) || 1)),
                            comment: String(row.comment ?? "").trim(),
                            status: row.status === "accepted" ? "accepted" : "pending",
                            created_at: row.created_at,
                            building: String(row.building ?? "").toUpperCase(),
                            building_name: getBuilding(buildingId)?.name ?? "",
                            room_code: String(row.room_code ?? "").trim(),
                            unit: String(row.unit ?? "").trim(),
                        };
                    })
                );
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

    // Close the open Sort or Filter menu when clicking outside of it or pressing Escape
    useEffect(() => {
        if (!openMenu) return;
        const activeRef = openMenu === "sort" ? sortRef : filterRef;

        const handlePointerDown = (e) => {
            if (activeRef.current && !activeRef.current.contains(e.target)) {
                setOpenMenu(null);
            }
        };

        const handleKeyDown = (e) => {
            if (e.key === "Escape") {
                setOpenMenu(null);
            }
        };

        document.addEventListener("pointerdown", handlePointerDown);
        window.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [openMenu]);

    // Apply the building filter, then the chosen sort order
    const visibleReviews = useMemo(() => {
        const filtered =
            selectedBuildings.size === 0
                ? reviews
                : reviews.filter((review) => selectedBuildings.has(review.building));
        return [...filtered].sort((a, b) =>
            sortBy === "oldest" ? -compareNewestFirst(a, b) : compareNewestFirst(a, b)
        );
    }, [reviews, selectedBuildings, sortBy]);

    const pendingCount = visibleReviews.filter((review) => review.status === "pending").length;

    const currentSortOption =
        SORT_OPTIONS.find((option) => option.value === sortBy) ?? SORT_OPTIONS[0];

    const filterLabel =
        selectedBuildings.size === 0
            ? "All buildings"
            : selectedBuildings.size === 1
              ? [...selectedBuildings][0]
              : `${selectedBuildings.size} buildings`;

    /*
    Purpose: Navigates back to the previous in-app page, or to /sudo (Sudo Mode) as the fallback.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleBack = () => {
        if (window.history.state?.idx > 0) {
            navigate(-1);
        } else {
            navigate("/sudo");
        }
    };

    /*
    Purpose: Ticks or unticks one building in the Filter menu.
    Parameters:
           code: building code, e.g. "LB"
    Return value:
           type: void
           description: NULL
    */
    const toggleBuilding = (code) => {
        setSelectedBuildings((prev) => {
            const next = new Set(prev);
            if (next.has(code)) next.delete(code);
            else next.add(code);
            return next;
        });
    };

    /*
    Purpose: Accepts a pending review so it is published on the User Reviews page.
    Parameters:
           review: the review to accept
    Return value:
           type: Promise<void>
           description: resolves when the request is finished
    */
    const handleAccept = async (review) => {
        if (busyId !== null) return;
        setBusyId(review.id);
        setActionError("");
        const result = await acceptReview(review.id);
        setBusyId(null);

        if (result.ok) {
            setReviews((prev) =>
                prev.map((item) => (item.id === review.id ? { ...item, status: "accepted" } : item))
            );
            return;
        }
        if (result.status === 401) {
            navigate("/admin/login", { replace: true });
            return;
        }
        setActionError(result.error);
    };

    /*
    Purpose: Rejects the review shown in the dialog: the reviewer is emailed and the review is hidden, so it leaves the list.
    Parameters:
           details: { reasons: string[], note: string } picked in the dialog
    Return value:
           type: Promise<{ ok: true } | { ok: false, error: string }>
           description: the result, so the dialog can show an error
    */
    const handleReject = async (details) => {
        const target = rejectTarget;
        const result = await rejectReview(target.id, details);

        if (result.ok) {
            setReviews((prev) => prev.filter((item) => item.id !== target.id));
            setRejectTarget(null);
        } else if (result.status === 401) {
            navigate("/admin/login", { replace: true });
        }
        return result;
    };

    return (
        <main className="reviews-page inspect-page">
            <header className="reviews-header">
                <div className="reviews-heading">
                    <h1 className="reviews-title">Review Inspection</h1>
                    <p className="reviews-subtitle">
                        Accept reviews to publish them on the User Reviews page, or reject them with a reason.
                    </p>
                </div>
            </header>

            <div className="reviews-toolbar">
                <div className="reviews-toolbar-start">
                    <button
                        type="button"
                        className="reviews-back-btn"
                        onClick={handleBack}
                        aria-label="Back to Sudo Mode"
                    >
                        <svg
                            className="reviews-back-icon"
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

                    <p className="reviews-count" aria-live="polite">
                        {`${visibleReviews.length} ${visibleReviews.length === 1 ? "review" : "reviews"} · ${pendingCount} pending`}
                    </p>
                </div>

                <div className="inspect-toolbar-end">
                    <div className="reviews-sort-dropdown" ref={sortRef}>
                        <button
                            type="button"
                            className="reviews-sort-btn"
                            aria-haspopup="listbox"
                            aria-expanded={openMenu === "sort"}
                            onClick={() => setOpenMenu((menu) => (menu === "sort" ? null : "sort"))}
                        >
                            <span className="reviews-sort-label">
                                Sort: {currentSortOption.label}
                            </span>
                            <span
                                className={`reviews-sort-caret${openMenu === "sort" ? " is-open" : ""}`}
                                aria-hidden="true"
                            >
                                ▾
                            </span>
                        </button>

                        {openMenu === "sort" && (
                            <ul
                                className="reviews-sort-menu"
                                role="listbox"
                                aria-label="Sort reviews"
                            >
                                {SORT_OPTIONS.map((option) => {
                                    const isSelected = option.value === sortBy;
                                    return (
                                        <li key={option.value} role="presentation">
                                            <button
                                                type="button"
                                                role="option"
                                                aria-selected={isSelected}
                                                className={`reviews-sort-option${
                                                    isSelected ? " is-selected" : ""
                                                }`}
                                                onClick={() => {
                                                    setSortBy(option.value);
                                                    setOpenMenu(null);
                                                }}
                                            >
                                                {option.label}
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>

                    <div className="reviews-sort-dropdown" ref={filterRef}>
                        <button
                            type="button"
                            className="reviews-sort-btn inspect-filter-btn"
                            aria-haspopup="true"
                            aria-expanded={openMenu === "filter"}
                            onClick={() => setOpenMenu((menu) => (menu === "filter" ? null : "filter"))}
                        >
                            <span className="reviews-sort-label">
                                Filter: {filterLabel}
                            </span>
                            <span
                                className={`reviews-sort-caret${openMenu === "filter" ? " is-open" : ""}`}
                                aria-hidden="true"
                            >
                                ▾
                            </span>
                        </button>

                        {openMenu === "filter" && (
                            <div
                                className="reviews-sort-menu inspect-filter-menu"
                                role="group"
                                aria-label="Filter by building"
                            >
                                <button
                                    type="button"
                                    className="inspect-filter-clear"
                                    onClick={() => setSelectedBuildings(new Set())}
                                    disabled={selectedBuildings.size === 0}
                                >
                                    Clear filter
                                </button>
                                {Object.values(BUILDINGS).map((building) => (
                                    <label key={building.code} className="inspect-filter-option">
                                        <input
                                            type="checkbox"
                                            checked={selectedBuildings.has(building.code)}
                                            onChange={() => toggleBuilding(building.code)}
                                        />
                                        <span className="inspect-filter-code">{building.code}</span>
                                        <span className="inspect-filter-name">{building.name}</span>
                                    </label>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {actionError && (
                <p className="inspect-banner" role="alert">
                    <span>{actionError}</span>
                    <button
                        type="button"
                        className="inspect-banner-close"
                        onClick={() => setActionError("")}
                        aria-label="Dismiss message"
                    >
                        ×
                    </button>
                </p>
            )}

            {status === "loading" ? (
                <div className="reviews-message" role="status" aria-live="polite">
                    <p>Loading reviews…</p>
                </div>
            ) : status === "error" ? (
                <div className="reviews-message" role="alert">
                    <p>{error}</p>
                    <button
                        type="button"
                        className="reviews-action-btn"
                        onClick={() => setAttempt((n) => n + 1)}
                    >
                        Try again
                    </button>
                </div>
            ) : visibleReviews.length === 0 ? (
                <div className="reviews-message" role="status" aria-live="polite">
                    <p>{selectedBuildings.size > 0 ? "No reviews match this filter" : "No reviews yet"}</p>
                    {selectedBuildings.size > 0 && (
                        <button
                            type="button"
                            className="reviews-action-btn"
                            onClick={() => setSelectedBuildings(new Set())}
                        >
                            Clear filter
                        </button>
                    )}
                </div>
            ) : (
                <section className="reviews-list" aria-label="Submitted comfort room reviews">
                    {visibleReviews.map((review, index) => (
                        <article
                            key={review.id}
                            className="review-card"
                            style={{ "--i": index }}
                        >
                            <div className="review-card-top">
                                <div className="review-reviewer">
                                    <div className="review-avatar" aria-hidden="true">
                                        {review.reviewer_name.charAt(0).toUpperCase()}
                                    </div>
                                    <div className="review-reviewer-info">
                                        <h2 className="review-reviewer-name">
                                            {review.reviewer_name}
                                        </h2>
                                        <p className="review-reviewer-email">
                                            {review.user_email}
                                        </p>
                                    </div>
                                </div>

                                <div className="review-meta-right">
                                    <div
                                        className="review-rating"
                                        role="img"
                                        aria-label={`Rated ${review.rating} out of ${MAX_RATING} Rubies`}
                                    >
                                        <span
                                            className="review-rubies"
                                            data-rating={review.rating}
                                            aria-hidden="true"
                                        >
                                            {Array.from({ length: MAX_RATING }, (_, i) => (
                                                <RubyGem key={i} index={i} on={i < review.rating} />
                                            ))}
                                        </span>
                                        <span className="review-rating-num" aria-hidden="true">
                                            {review.rating}/{MAX_RATING}
                                        </span>
                                    </div>

                                    <time
                                        className="review-date"
                                        dateTime={review.created_at || undefined}
                                    >
                                        {formatReviewDate(review.created_at)}
                                    </time>
                                </div>
                            </div>

                            <div className="review-location-row">
                                <span className="review-location-badge">
                                    {review.building} · {review.room_code}
                                    {review.unit ? ` — ${review.unit}` : ""}
                                </span>
                                {review.building_name && (
                                    <span className="review-building-name">
                                        {review.building_name}
                                    </span>
                                )}
                                <span
                                    className={`inspect-status ${
                                        review.status === "accepted" ? "is-published" : "is-pending"
                                    }`}
                                >
                                    {review.status === "accepted" ? "Published" : "Pending"}
                                </span>
                            </div>

                            <p
                                className={`review-comment${
                                    review.comment ? "" : " is-empty"
                                }`}
                            >
                                {review.comment || "No written comment provided."}
                            </p>

                            <div className="inspect-actions">
                                {review.status === "pending" && (
                                    <button
                                        type="button"
                                        className="inspect-btn is-accept"
                                        onClick={() => handleAccept(review)}
                                        disabled={busyId !== null}
                                    >
                                        {busyId === review.id ? "Accepting…" : "Accept"}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="inspect-btn is-reject"
                                    onClick={() => setRejectTarget(review)}
                                    disabled={busyId !== null}
                                >
                                    {review.status === "pending" ? "Reject" : "Remove"}
                                </button>
                            </div>
                        </article>
                    ))}
                </section>
            )}

            {rejectTarget && (
                <RejectDialog
                    review={rejectTarget}
                    onConfirm={handleReject}
                    onClose={() => setRejectTarget(null)}
                />
            )}
        </main>
    );
}

export default Review_Inspection;