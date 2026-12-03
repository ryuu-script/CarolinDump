/*
Purpose: Inspector tab content: pick any table to look at its rows (read-only).
Dependencies:
         JSX: components/Table_Picker.jsx
         CSS: NULL
         JS: NULL
*/

// imports
import Table_Picker from "../components/Table_Picker.jsx";

/*
Purpose: Renders the table picker for the Inspector.
Parameters: NULL
Return value:
       type: JSX.Element
       description: the Inspector start page
*/
function Inspector() {
    return <Table_Picker basePath="/sudo/inspector" hue="peach" />;
}

export default Inspector;