// Paste into the Title Catalog Apps Script project, then:
//  1. Project Settings > Script properties: FIREBASE_API_KEY = the web API key of the site's Firebase project,
//     ALLOWED_DOMAIN = story.co
//  2. Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
//  3. Put the /exec URL in VITE_TITLE_CATALOG_URL.
// "Anyone" only lets the request reach the script; the data is returned only for a valid, verified
// Firebase sign-in from ALLOWED_DOMAIN (the site posts the user's ID token as the request body).
function doPost(e) {
  const props = PropertiesService.getScriptProperties();
  const res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + props.getProperty('FIREBASE_API_KEY'), {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ idToken: String((e.postData && e.postData.contents) || '') }) });
  const user = res.getResponseCode() === 200 ? (JSON.parse(res.getContentText()).users || [])[0] : null;
  const ok = user && user.emailVerified && String(user.email).toLowerCase().endsWith('@' + props.getProperty('ALLOWED_DOMAIN'));
  return json(ok ? catalog() : { error: 'unauthorized' });
}

function catalog() {
  const sh = SpreadsheetApp.getActive().getSheetByName('Titles');
  const n = sh.getLastRow() - 1;
  const titles = n < 1 ? [] : sh.getRange(2, 1, n, 9).getValues()
    .filter(v => /^[A-Z]{4}$/.test(String(v[0]).trim()) && String(v[2]).trim())
    .map(v => ({ code: String(v[0]).trim(), name: String(v[1]).trim(), partner: String(v[2]).trim(),
      ratio: String(v[7]).trim(), languages: String(v[8]).split(/,\s*/).map(x => x.trim()).filter(Boolean) }));
  return { titles };
}

const json = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
