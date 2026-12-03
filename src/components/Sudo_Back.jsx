/*
Purpose: The Back button used on every Sudo Mode page: goes to the previous in-app page, or to a fallback page when there is none.
Dependencies:
         JSX: NULL
         CSS: stylesheets/sudo_mode.css
         JS: NULL
*/

// imports
import { useNavigate } from "react-router-dom";
import "../stylesheets/sudo_mode.css";

/*
Purpose: Renders the Back pill button.
Parameters:
       fallback: path to open when there is no previous in-app page
       exact: when true, always opens the fallback page (used inside the tabbed Sudo Mode, where history mixes tabs)
       label: accessible name of the button
Return value:
       type: JSX.Element
       description: the Back button
*/
function Sudo_Back({ fallback = "/sudo", label = "Back", exact = false }) {
    const navigate = useNavigate();

    /*
    Purpose: Navigates back to the previous in-app page, or to the fallback page.
    Parameters: NULL
    Return value:
           type: void
           description: NULL
    */
    const handleBack = () => {
        if (!exact && window.history.state?.idx > 0) {
            navigate(-1);
        } else {
            navigate(fallback);
        }
    };

    return (
        <button type="button" className="sudo-back-btn" onClick={handleBack} aria-label={label}>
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
    );
}

export default Sudo_Back;