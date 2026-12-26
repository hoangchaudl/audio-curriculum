# StoryCo Audio Operations

A separate workspace at **`/audiohub/`**, next to the Audio Training Program (`/`).
It shares the Firebase project and sign-in session, nothing else: its own entry
(`audiohub/index.html` → `src/operations/`), navigation, state, listeners,
access checks and Firestore collections. The Training Program never downloads it.

Pages (hash routes, so refresh and back/forward work): Home `#/`, SOPs & Standards
`#/sops`, Handoff & QC `#/checklists`, Schedule `#/schedule`, Resources &
Templates `#/resources`, Access `#/access` (admins).

Handoff & QC opens at `#/handoff` (steps `creative-qc`, `session`, `mix-qc`, `final-mix`, plus `guidelines`). Editors and admins change its wording at
`#/handoff/edit` (saved to `operationsHandoff/content`, not the checklist editor; `handoff/data.ts` is shown
until the first save); `#/checklists` still lists editable checklists (no link from Handoff & QC).

## Access model

| Who | Operations access |
| --- | --- |
| Training Program `admin` | Operations admin, automatically |
| Anyone else | Only with an active `operationsMembers/{email}` membership |

Membership roles: `member` reads published content; `editor` also creates and edits
drafts; `admin` also publishes, archives, edits live content and manages access.
No other Training Program role (trainee, engineer, reviewer, leadership) grants
anything, and a membership never changes or adds Training Program access.

A membership counts only when the person is signed in with that **verified** email
and already has a Training Program profile (`users/{uid}`). Memberships are keyed
by lowercased email (not uid) so Operations admins can grant access without reading
the private user roster - the same verified-email check invites use.

Content lives in `operationsContent/{id}` (`type`: sop / checklist / schedule /
resource, `status`: draft / published / archived). Editors can never change a
published or archived document; to update one they create a revision draft
("Propose changes"), which an admin publishes over the original in one atomic write.

### Granting access (admin)

1. Open `/audiohub/#/access` (Training Program admins see **Access** in the sidebar).
2. Enter the person's account email, an optional name, and a role. **Grant access**.
3. Change a role with the dropdown; **Revoke** removes access immediately (open
   sessions lose it live); **Restore** gives it back.

The first Operations admins are Training Program admins; they can grant `admin` to others.

## Release steps (not done by this change)

Run from a machine with Editor/Owner access to the Firebase project, after review:

1. `npm ci && npm run lint && npm test && npm run test:rules && npm run build`
2. `firebase deploy --only firestore:rules` - adds the `operationsMembers` and
   `operationsContent` rules; existing Training Program rules are unchanged.
3. No index deploy needed: Operations queries are single-field (`status ==
   'published'`), which Firestore indexes automatically. `firestore.indexes.json` is unchanged.
4. `firebase deploy --only hosting` - ships `dist/audiohub/` plus the new
   `/audiohub` rewrite (placed before the catch-all).
5. Sign in at `/audiohub/` as a Training Program admin and grant the first memberships.

Rollback: redeploy the previous hosting release; the extra rules are inert without the page.

## Local testing

`npm run test:rules` runs the Operations rules tests (`tests/operations.rules.test.mjs`)
with the existing ones against the emulator (demo project, fake accounts).

To click through the app locally without touching real data, put
`VITE_FIREBASE_EMULATORS=true` in `.env.local` (gitignored), start the Auth and
Firestore emulators under `--project demo-audio-curriculum`, and create test
accounts there. With the variable unset (every real build), `src/firebase.ts`
behaves exactly as before.

## Not in this phase

Episode-specific tracking and reporting, shared checklist completion records, file
uploads, a calendar, a link from the Training Program to Operations, changes to the
invite/sign-up flow, and blocking Operations-only staff from the Training Program.

## Languages, workshops and naming

The English / Tiếng Việt selector remembers the interface language in this browser.
Team-authored documents and custom naming tokens stay as entered.

**Workshops** (`#/workshops`): editors add a title, notes and YouTube links
(`Label | URL`, one per line), then an admin publishes the draft. The workshop
page embeds supported YouTube videos and includes a fallback link.

**Title assignments** (`#/titles`): editors/admins enter a title, filename code,
custom pattern and assignee account emails (one per line). An admin publishes it.
For example only: `{title}_EP{episode}_{version}.{extension}`. Any placeholder
starting with an ASCII letter and containing letters, numbers or underscores is
supported. Add separate assignments for naming variations and label them clearly.
No naming standards or title assignments are preloaded.

**Naming Builder** (`#/naming`): members select a published title assigned to their
signed-in email, enter the custom fields and copy the filename. `{title}` uses
the configured title code. Inputs preserve leading zeroes and are not stored.
Unsafe filename characters and output longer than 240 characters are rejected.
Assignments do not grant access; published assignment documents remain visible
to all authorized Operations members, just like other published content.

Deploy both `firestore:rules` and `hosting` when releasing these additions.
