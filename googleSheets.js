const { google } = require("googleapis");
const { JWT } = require("google-auth-library");

// Use environment variables instead of service account file
const client = new JWT({
  email: process.env.GOOGLE_SHEET_CLIENT_EMAIL,
  key: process.env.GOOGLE_SHEET_PRIVATE_KEY?.replace(/\\n/g, "\n"),
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});

const sheets = google.sheets({ version: "v4", auth: client });

async function getSheetData(sheetId, range) {
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: sheetId,
      range,
    });
    return res.data.values || [];
  } catch (error) {
    console.error("Error getting sheet data:", error);
    throw error;
  }
}

async function appendRow(sheetId, range, values) {
  try {
    await sheets.spreadsheets.values.append({
      spreadsheetId: sheetId,
      range,
      valueInputOption: "USER_ENTERED",
      resource: { values: [values] },
    });
    console.log("Row appended successfully");
  } catch (error) {
    console.error("Error appending row:", error);
    throw error;
  }
}

module.exports = { getSheetData, appendRow };
