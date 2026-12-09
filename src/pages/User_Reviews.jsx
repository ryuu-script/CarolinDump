/*
Purpose: Displays student comfort room reviews with a Sort dropdown menu, Back navigation, and empty state until reviews are added.
Dependencies:
         JSX: NULL
         CSS: stylesheets/user_reviews.css
         JS: server-api/reviews.js, data/buildings.js
*/

// imports
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { fetchReviews } from "../../server-api/reviews.js";
import { BUILDINGS, getBuilding } from "../data/buildings.js";
import "../stylesheets/user_reviews.css";

const MAX_RATING = 5;

// Ordered list of campus buildings derived from BUILDINGS for the building filter checklist
const BUILDING_OPTIONS = Object.entries(BUILDINGS).map(([id, building]) => ({
    id,
    code: String(building.code).trim().toUpperCase(),
    name: building.name,
    label: `${building.code} - ${building.name}`,
}));

// Default selection includes every building code from BUILDINGS
const ALL_BUILDING_CODES = BUILDING_OPTIONS.map((building) => building.code);

// Dropdown options for sorting reviews; default is "newest" (Date: Newest first)
const SORT_OPTIONS = [
    { value: "newest", label: "Date: Newest first" },
    { value: "oldest", label: "Date: Oldest first" },
    { value: "rating-high", label: "Rating: High to Low" },
    { value: "rating-low", label: "Rating: Low to High" },
];

// Initial reviews array (empty for now so the page shows "No reviews yet").
// Add review objects here or pass them to addReview() later:
// {
//     id: 1,
//     reviewer_name: "Juan Dela Cruz",
//     rating: 5,                        // 1–5
//     created_at: "2026-11-17",         // ISO date or timestamp string
//     comment: "Spotless and stocked!",
// }
const INITIAL_REVIEWS = [];

/*
Purpose: Normalizes a raw review object so reviews added via INITIAL_REVIEWS, addReview(), or a form share a consistent shape.
Parameters:
       raw: object containing reviewer name, rating (1–5), date submitted, and comment
       fallbackId: numeric id used when raw.id is not provided
Return value:
       type: Object
       description: normalized review object
*/
function createReview(raw = {}, fallbackId = 1) {
    const rawRating = Number(raw.rating);
    const validRating = Number.isFinite(rawRating)
        ? Math.min(MAX_RATING, Math.max(1, Math.round(rawRating)))
        : 1;

    return {
        id: raw.id ?? fallbackId,
        reviewer_name:
            String(raw.reviewer_name ?? raw.reviewerName ?? raw.name ?? "Anonymous").trim() ||
            "Anonymous",
        user_email: String(raw.user_email ?? raw.email ?? "").trim(),
        rating: validRating,
        created_at:
            raw.created_at ?? raw.dateSubmitted ?? raw.date ?? new Date().toISOString(),
        comment: String(raw.comment ?? "").trim(),
        building: String(raw.building ?? "").trim().toUpperCase(),
        building_id: String(raw.building_id ?? raw.building ?? "").trim().toLowerCase(),
        building_name: String(raw.building_name ?? "").trim(),
        room_code: String(raw.room_code ?? "").trim(),
        unit: String(raw.unit ?? "").trim(),
    };
}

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
Purpose: Returns a new array of reviews sorted by the user's selected option.
Parameters:
       reviews: array of review objects
       sortBy: selected sort key ("newest", "oldest", "rating-high", or "rating-low")
Return value:
       type: Object[]
       description: sorted copy of the reviews array
*/
function sortReviews(reviews, sortBy) {
    // Clone the array before sorting so React state is never mutated in place
    return [...reviews].sort((a, b) => {
        if (sortBy === "oldest") {
            // Date: Oldest first — invert the newest-first comparison so earlier dates appear first
            return -compareNewestFirst(a, b);
        }

        if (sortBy === "rating-high") {
            // Rating: High to Low — sort by rating descending (5 down to 1)
            const ratingDiff = Number(b.rating) - Number(a.rating);
            // Tie-breaker: for equal ratings, show the newer review first
            return ratingDiff !== 0 ? ratingDiff : compareNewestFirst(a, b);
        }

        if (sortBy === "rating-low") {
            // Rating: Low to High — sort by rating ascending (1 up to 5)
            const ratingDiff = Number(a.rating) - Number(b.rating);
            // Tie-breaker: for equal ratings, show the newer review first
            return ratingDiff !== 0 ? ratingDiff : compareNewestFirst(a, b);
        }

        // Default ("newest") — Date: Newest first
        return compareNewestFirst(a, b);
    });
}

/*
Purpose: Normalizes a bathroom room code or search query by lowercasing it and stripping all whitespace for flexible matching.
Parameters:
       value: raw room_code or search input string
Return value:
       type: string
       description: lowercased string with all whitespace removed
*/
function normalizeRoomCode(value) {
    return String(value ?? "").toLowerCase().replace(/\s+/g, "");
}

/*
Purpose: Filters reviews to those belonging to any of the selected campus building codes.
Parameters:
       reviews: array of review objects
       selectedBuildings: Set of uppercase building codes (e.g. "LB", "CHURCH")
Return value:
       type: Object[]
       description: matching reviews, or all reviews when every building is selected
*/
function filterReviewsByBuilding(reviews, selectedBuildings) {
    if (selectedBuildings.size === ALL_BUILDING_CODES.length) return reviews;
    return reviews.filter((review) => selectedBuildings.has(review.building));
}

/*
Purpose: Filters reviews to those whose room_code partially matches the search query after normalizing case and whitespace.
Parameters:
       reviews: array of review objects
       query: raw bathroom search string entered by the user
Return value:
       type: Object[]
       description: matching reviews, or all reviews when the normalized query is empty
*/
function filterReviewsByRoom(reviews, query) {
    const normalizedQuery = normalizeRoomCode(query);
    if (!normalizedQuery) return reviews;
    return reviews.filter((review) =>
        normalizeRoomCode(review.room_code).includes(normalizedQuery)
    );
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
Purpose: Renders the User Reviews page with a Back button, Sort dropdown menu, and empty state or review list.
Parameters:
       initialReviews: optional starting array of reviews (defaults to INITIAL_REVIEWS)
Return value:
       type: JSX.Element
       description: the User Reviews page
*/
function User_Reviews({ initialReviews = INITIAL_REVIEWS }) {
    const navigate = useNavigate();

    // Reviews state starts empty by default and can be populated via INITIAL_REVIEWS, props, or addReview()
    const [reviews, setReviews] = useState(() =>
        initialReviews.map((item, idx) => createReview(item, idx + 1))
    );

    const [status, setStatus] = useState("loading");
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);

    // Load reviews from the API
    useEffect(() => {
        const controller = new AbortController();

        setStatus("loading");
        setError("");

        fetchReviews({ signal: controller.signal })
            .then((rows) => {
                setReviews(
                    rows.map((row, idx) => {
                        const buildingId = String(row.building ?? "").toLowerCase();
                        const email = String(row.user_email ?? "").trim();
                        return createReview(
                            {
                                ...row,
                                reviewer_name: email.split("@")[0] || "Anonymous",
                                building_id: buildingId,
                                building_name: getBuilding(buildingId)?.name ?? "",
                            },
                            idx + 1
                        );
                    })
                );
                setStatus("ready");
            })
            .catch((err) => {
                if (err.name === "AbortError") return;
                setError(err.message || "Something went wrong.");
                setStatus("error");
            });

        return () => controller.abort();
    }, [attempt]);

    // Default sort order is "newest" (Date: Newest first)
    const [sortBy, setSortBy] = useState("newest");
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const dropdownRef = useRef(null);
    const [searchQuery, setSearchQuery] = useState("");
    const searchInputRef = useRef(null);

    // Building filter state: appliedBuildings drives the list; pendingBuildings holds edits until Apply
    const [appliedBuildings, setAppliedBuildings] = useState(() => new Set(ALL_BUILDING_CODES));
    const [pendingBuildings, setPendingBuildings] = useState(() => new Set(ALL_BUILDING_CODES));
    const [filterOpen, setFilterOpen] = useState(false);
    const filterRef = useRef(null);
    const filterBtnRef = useRef(null);

    /*
    Purpose: Appends a new review ({ reviewer_name, rating, created_at, comment }) to the page state.
    Parameters:
           newReview: review object to add
    Return value:
           type: void
           description: NULL
    */
    const addReview = useCallback((newReview) => {
        setReviews((prev) => [createReview(newReview, prev.length + 1), ...prev]);
    }, []);

    /*
    Purpose: Closes the building filter panel and restores pending checkboxes to the last applied selection.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const closeFilterPanel = useCallback(() => {
        setFilterOpen(false);
        setPendingBuildings(new Set(appliedBuildings));
    }, [appliedBuildings]);

    // Close the Sort dropdown when clicking outside of it or pressing Escape
    useEffect(() => {
        if (!dropdownOpen) return;

        const handlePointerDown = (e) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
                setDropdownOpen(false);
            }
        };

        const handleKeyDown = (e) => {
            if (e.key === "Escape") {
                setDropdownOpen(false);
            }
        };

        document.addEventListener("pointerdown", handlePointerDown);
        window.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [dropdownOpen]);

    // Close the Filter panel and discard pending selections on outside click or Escape
    useEffect(() => {
        if (!filterOpen) return;

        const handlePointerDown = (e) => {
            if (filterRef.current && !filterRef.current.contains(e.target)) {
                closeFilterPanel();
            }
        };

        const handleKeyDown = (e) => {
            if (e.key === "Escape") {
                const focusInside = filterRef.current?.contains(document.activeElement);
                closeFilterPanel();
                if (focusInside) {
                    filterBtnRef.current?.focus();
                }
            }
        };

        document.addEventListener("pointerdown", handlePointerDown);
        window.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [filterOpen, closeFilterPanel]);

    // Pipeline: building filter, then bathroom search, then Sort
    const sortedReviews = useMemo(
        () =>
            sortReviews(
                filterReviewsByRoom(
                    filterReviewsByBuilding(reviews, appliedBuildings),
                    searchQuery
                ),
                sortBy
            ),
        [reviews, appliedBuildings, searchQuery, sortBy]
    );

    const isFilterActive = appliedBuildings.size < ALL_BUILDING_CODES.length;
    const isPendingEmpty = pendingBuildings.size === 0;

    /*
    Purpose: Toggles the Sort dropdown and closes the building filter panel if it is open.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleToggleSort = () => {
        if (!dropdownOpen && filterOpen) {
            closeFilterPanel();
        }
        setDropdownOpen((open) => !open);
    };

    /*
    Purpose: Opens the building filter panel synced with the applied selection (closing Sort), or closes it and discards pending edits.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleToggleFilter = () => {
        if (filterOpen) {
            closeFilterPanel();
            return;
        }
        setDropdownOpen(false);
        setPendingBuildings(new Set(appliedBuildings));
        setFilterOpen(true);
    };

    /*
    Purpose: Toggles a single building code inside the pending filter selection without applying it yet.
    Parameters:
           code: uppercase building code (e.g. "LB")
    Return value:
           type: void
           description: NULL
    */
    const handleToggleBuilding = (code) => {
        setPendingBuildings((prev) => {
            const next = new Set(prev);
            if (next.has(code)) {
                next.delete(code);
            } else {
                next.add(code);
            }
            return next;
        });
    };

    /*
    Purpose: Checks every building in the pending filter selection.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleSelectAllBuildings = () => {
        setPendingBuildings(new Set(ALL_BUILDING_CODES));
    };

    /*
    Purpose: Unchecks every building in the pending filter selection.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleClearAllBuildings = () => {
        setPendingBuildings(new Set());
    };

    /*
    Purpose: Commits the pending building selection to the applied filter and closes the panel.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleApplyFilter = () => {
        if (pendingBuildings.size === 0) return;
        setAppliedBuildings(new Set(pendingBuildings));
        setFilterOpen(false);
        filterBtnRef.current?.focus();
    };

    /*
    Purpose: Closes the filter panel via the Close button, discarding pending edits and returning focus to the Filter trigger.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleCloseFilter = () => {
        closeFilterPanel();
        filterBtnRef.current?.focus();
    };

    /*
    Purpose: Updates the bathroom search query as the user types.
    Parameters:
           e: input change event from the search field
    Return value:
           type: void
           description: NULL
    */
    const handleSearchChange = (e) => {
        setSearchQuery(e.target.value);
    };

    /*
    Purpose: Clears the bathroom search query and returns keyboard focus to the search input.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleClearSearch = () => {
        setSearchQuery("");
        searchInputRef.current?.focus();
    };

    /*
    Purpose: Clears the bathroom search query when the user presses Escape inside the search input.
    Parameters:
           e: keyboard event from the search input
    Return value:
           type: void
           description: NULL
    */
    const handleSearchKeyDown = (e) => {
        if (e.key === "Escape" && searchQuery) {
            e.preventDefault();
            setSearchQuery("");
        }
    };

    const currentSortOption =
        SORT_OPTIONS.find((option) => option.value === sortBy) ?? SORT_OPTIONS[0];

    /*
    Purpose: Navigates back to the previous in-app page, or to /student (Campus Map Dashboard) as the main page fallback.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleBack = () => {
        if (window.history.state?.idx > 0) {
            navigate(-1);
        } else {
            navigate("/student");
        }
    };

    return (
        <main className="reviews-page" data-ready={Boolean(addReview)}>
            <header className="reviews-header">
                <div className="reviews-heading">
                    <h1 className="reviews-title">User Reviews</h1>
                    <p className="reviews-subtitle">
                        See how fellow Carolinians rated comfort rooms across campus.
                    </p>
                </div>

                <Link className="reviews-submit-link" to="/reviews/submit">
                    + Submit a Review
                </Link>
            </header>

            <div className="reviews-toolbar">
                <div className="reviews-toolbar-start">
                    <button
                        type="button"
                        className="reviews-back-btn"
                        onClick={handleBack}
                        aria-label="Back to main page"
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
                        {`${sortedReviews.length} ${
                            sortedReviews.length === 1 ? "review" : "reviews"
                        }`}
                    </p>
                </div>

                <div className="reviews-toolbar-end">
                    {/* Building filter dropdown */}
                    <div className="reviews-filter-dropdown" ref={filterRef}>
                        <button
                            ref={filterBtnRef}
                            type="button"
                            className={`reviews-filter-btn${isFilterActive ? " is-active" : ""}`}
                            aria-haspopup="dialog"
                            aria-expanded={filterOpen}
                            aria-controls="reviews-filter-panel"
                            onClick={handleToggleFilter}
                        >
                            <span className="reviews-filter-label">
                                {isFilterActive
                                    ? `Filter (${appliedBuildings.size})`
                                    : "Filter"}
                            </span>
                            <span
                                className={`reviews-filter-caret${filterOpen ? " is-open" : ""}`}
                                aria-hidden="true"
                            >
                                ▾
                            </span>
                        </button>

                        {filterOpen && (
                            <div
                                id="reviews-filter-panel"
                                className="reviews-filter-panel"
                                role="dialog"
                                aria-label="Filter reviews by building"
                            >
                                {/* Bulk checklist selection controls */}
                                <div className="reviews-filter-header">
                                    <button
                                        type="button"
                                        className="reviews-filter-quick-btn"
                                        onClick={handleSelectAllBuildings}
                                    >
                                        Select all
                                    </button>
                                    <button
                                        type="button"
                                        className="reviews-filter-quick-btn"
                                        onClick={handleClearAllBuildings}
                                    >
                                        Clear all
                                    </button>
                                </div>

                                {/* Scrollable list of campus buildings */}
                                <ul className="reviews-filter-list">
                                    {BUILDING_OPTIONS.map((building) => {
                                        const inputId = `reviews-filter-building-${building.id}`;
                                        const isChecked = pendingBuildings.has(building.code);
                                        return (
                                            <li
                                                key={building.id}
                                                className="reviews-filter-item"
                                            >
                                                <label
                                                    className="reviews-filter-option"
                                                    htmlFor={inputId}
                                                >
                                                    <input
                                                        id={inputId}
                                                        type="checkbox"
                                                        className="reviews-filter-checkbox"
                                                        checked={isChecked}
                                                        onChange={() =>
                                                            handleToggleBuilding(building.code)
                                                        }
                                                    />
                                                    <span className="reviews-filter-option-text">
                                                        {building.label}
                                                    </span>
                                                </label>
                                            </li>
                                        );
                                    })}
                                </ul>

                                {/* Validation hint shown when all buildings are unchecked */}
                                {isPendingEmpty && (
                                    <p
                                        id="reviews-filter-hint"
                                        className="reviews-filter-hint"
                                        role="status"
                                        aria-live="polite"
                                    >
                                        Select at least one building
                                    </p>
                                )}

                                {/* Panel footer with Close (discard) and Apply (commit) actions */}
                                <div className="reviews-filter-footer">
                                    <button
                                        type="button"
                                        className="reviews-filter-close"
                                        onClick={handleCloseFilter}
                                    >
                                        Close
                                    </button>
                                    <button
                                        type="button"
                                        className="reviews-filter-apply"
                                        disabled={isPendingEmpty}
                                        aria-describedby={
                                            isPendingEmpty ? "reviews-filter-hint" : undefined
                                        }
                                        onClick={handleApplyFilter}
                                    >
                                        Apply
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="reviews-sort-dropdown" ref={dropdownRef}>
                        <button
                            type="button"
                            className="reviews-sort-btn"
                            aria-haspopup="listbox"
                            aria-expanded={dropdownOpen}
                            onClick={handleToggleSort}
                        >
                            <span className="reviews-sort-label">
                                Sort: {currentSortOption.label}
                            </span>
                            <span
                                className={`reviews-sort-caret${dropdownOpen ? " is-open" : ""}`}
                                aria-hidden="true"
                            >
                                ▾
                            </span>
                        </button>

                        {dropdownOpen && (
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
                                                    setDropdownOpen(false);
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

                    {/* Bathroom room_code search bar */}
                    <div className="reviews-search">
                        <svg
                            className="reviews-search-icon"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                            focusable="false"
                        >
                            <circle cx="11" cy="11" r="7" />
                            <path d="M20 20l-3.5-3.5" />
                        </svg>

                        <input
                            ref={searchInputRef}
                            type="search"
                            className="reviews-search-input"
                            value={searchQuery}
                            onChange={handleSearchChange}
                            onKeyDown={handleSearchKeyDown}
                            placeholder="Search e.g. LB412"
                            aria-label="Search reviews by bathroom number"
                            autoComplete="off"
                            spellCheck={false}
                        />

                        {/* Clear button shown only when the search input has text */}
                        {searchQuery.length > 0 && (
                            <button
                                type="button"
                                className="reviews-search-clear"
                                onClick={handleClearSearch}
                                aria-label="Clear bathroom search"
                            >
                                ✕
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {status === "loading" ? (
                <div className="reviews-message" role="status" aria-live="polite">
                    <p>Loading reviews…</p>
                </div>
            ) : status === "error" ? (
                <div className="reviews-message" role="alert">
                    <p>{error}</p>
                    <button
                        type="button"
                        className="reviews-submit-link"
                        onClick={() => setAttempt((n) => n + 1)}
                    >
                        Try again
                    </button>
                </div>
            ) : sortedReviews.length === 0 ? (
                <div className="reviews-message" role="status" aria-live="polite">
                    {/* Distinguish empty database, active building filter, and bathroom search with no matches */}
                    <p>
                        {reviews.length === 0
                            ? "No reviews yet"
                            : isFilterActive
                              ? "No reviews match your filters"
                              : "No reviews found for that bathroom."}
                    </p>
                </div>
            ) : (
                <section className="reviews-list" aria-label="Submitted comfort room reviews">
                    {sortedReviews.map((review, index) => (
                        <article
                            key={review.id ?? `${review.reviewer_name}-${review.created_at}-${index}`}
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
                                        {review.user_email && (
                                            <p className="review-reviewer-email">
                                                {review.user_email}
                                            </p>
                                        )}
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

                            {(review.room_code || review.unit || review.building) && (
                                <div className="review-location-row">
                                    {review.building_id ? (
                                        <Link
                                            className="review-location-badge"
                                            to={`/building/${review.building_id}`}
                                        >
                                            {review.building} · {review.room_code}
                                            {review.unit ? ` — ${review.unit}` : ""}
                                        </Link>
                                    ) : (
                                        <span className="review-location-badge">
                                            {review.room_code}
                                            {review.unit ? ` — ${review.unit}` : ""}
                                        </span>
                                    )}
                                    {review.building_name && (
                                        <span className="review-building-name">
                                            {review.building_name}
                                        </span>
                                    )}
                                </div>
                            )}

                            <p
                                className={`review-comment${
                                    review.comment ? "" : " is-empty"
                                }`}
                            >
                                {review.comment || "No written comment provided."}
                            </p>
                        </article>
                    ))}
                </section>
            )}
        </main>
    );
}

export default User_Reviews;