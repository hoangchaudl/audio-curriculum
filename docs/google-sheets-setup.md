# Connecting the deadline sheet (Resource Planner)

The planner reads the sheet in the browser with the signed-in person's own
Google account, read-only (`spreadsheets.readonly`). No service account, no
client secret, no public sheet. The access token is kept in memory only and is
gone after a reload.

## One-time setup (Google Cloud console)

1. Pick a project (the Firebase project's Google Cloud project is fine).
2. **APIs & Services → Library**: enable **Google Sheets API**.
3. **Google Auth Platform** (OAuth consent screen): user type **Internal** if the
   team is on Google Workspace. Add the scope
   `https://www.googleapis.com/auth/spreadsheets.readonly`.
   With **External**, add each planner as a test user.
4. **Clients → Create client → Web application**. Under *Authorised JavaScript
   origins* add every origin that serves the Audio Hub, without a path:
   - `http://localhost:3000` (and the port you use locally)
   - `https://<your hosting domain>` (each domain, including `web.app` and `firebaseapp.com` if used)
   No redirect URI is needed.
5. Put the client ID in `.env.local` as `VITE_GOOGLE_CLIENT_ID` (see
   `.env.example`), then rebuild. Vite reads it at build time.

## Source

Set `VITE_DEADLINE_SHEET_ID` (the part of the sheet URL between `/d/` and
`/edit`) per environment. It is not committed, because this repository is public.
The range defaults to `'Trailer Deadlines'!A2:S` (headers in row 2); override it
with `VITE_DEADLINE_SHEET_RANGE`.

Headers are matched by name: `Title`, `Trailer`, `Pod`, `Voice Ready`,
`Internal CR1`, `External CR1`, `Final`, `Delivery Batch`. A missing or repeated
header stops the read with a message.

## Using it

Planner → **Import deadlines** → **Refresh deadlines** (the first time also asks
Google for access) → check the rows → **Apply selected**. The sheet is never
written to. Refresh happens only when you press it.

Deploy `firestore.rules` together with the app: the refresh metadata and time
logs need the new rules.
