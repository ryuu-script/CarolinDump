/*
Purpose: Data Manager start page: pick any table, then add, edit or delete its rows.
Dependencies:
         JSX: components/Table_Picker.jsx
         CSS: NULL
         JS: NULL
*/

// imports
import Table_Picker from "../components/Table_Picker.jsx";

/*
Purpose: Renders the table picker for the Data Manager.
Parameters: NULL
Return value:
       type: JSX.Element
       description: the Data Manager start page
*/
function Data_Manager() {
    return <Table_Picker title="Data Manager" basePath="/sudo/data" hue="green" />;
}

export default Data_Manager;