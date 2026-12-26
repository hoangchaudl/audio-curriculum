// Read-only access to the deadline sheet with the signed-in person's own Google
// consent. Separate from the Firebase login. The token lives in this module's
// memory only: never stored, never logged, gone on reload.

const env = import.meta.env;
export const CLIENT_ID: string = env.VITE_GOOGLE_CLIENT_ID ?? '';
// No default: this repository is public, so the team's sheet is named in the environment.
export const SHEET_ID: string = env.VITE_DEADLINE_SHEET_ID ?? '';
export const SHEET_RANGE: string = env.VITE_DEADLINE_SHEET_RANGE || "'Trailer Deadlines'!A2:S";
export const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`;
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';

export class SheetError extends Error {}

let token = '';
let expiresAt = 0;
export const isConnected = () => !!token && Date.now() < expiresAt;

const oauth = () => (window as any).google?.accounts?.oauth2;
let loading: Promise<void> | null = null;
// Loaded ahead of the click, because the consent popup must open inside it.
export const loadGoogle = () => loading ??= new Promise<void>((resolve, reject) => {
  if (oauth()) return resolve();
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.onload = () => resolve();
  s.onerror = () => { loading = null; s.remove(); reject(new SheetError('Could not reach Google. Check the connection and try again.')); };
  document.head.append(s);
});

// One consent popup for one read-only scope. Also used by the Launch Calendar sync.
export const googleToken = async (scope: string): Promise<{ token: string; expiresAt: number }> => {
  if (!oauth()) await loadGoogle();
  return new Promise((resolve, reject) => {
    const denied = () => reject(new SheetError('Google access was not granted.'));
    oauth().initTokenClient({
      client_id: CLIENT_ID,
      scope,
      callback: (r: any) => {
        if (r.error || !r.access_token || !oauth().hasGrantedAllScopes(r, scope)) return denied();
        resolve({ token: r.access_token, expiresAt: Date.now() + (Number(r.expires_in) - 60) * 1000 });
      },
      error_callback: (e: any) => (e?.type === 'popup_failed_to_open'
        ? reject(new SheetError('The browser blocked the Google window. Allow popups for this site, then try again.'))
        : denied()),
    }).requestAccessToken();
  });
};

export const connect = async () => { ({ token, expiresAt } = await googleToken(SCOPE)); };

export const disconnect = () => {
  if (token) oauth()?.revoke(token);
  token = '';
  expiresAt = 0;
};

// Cells as text; dates arrive as Sheets serial numbers, so no time zone is involved.
export const readSheet = async (): Promise<string[][]> => {
  if (!isConnected()) throw new SheetError('The Google session expired. Connect again.');
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent(SHEET_RANGE)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`;
  let res: Response;
  try { res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } }); }
  catch { throw new SheetError('Could not reach Google. Check the connection and try again.'); }
  if (res.status === 401) { token = ''; throw new SheetError('The Google session expired. Connect again.'); }
  if (res.status === 403) throw new SheetError('This Google account cannot read the sheet, or the Sheets API is not enabled.');
  if (res.status === 429) throw new SheetError('Google is limiting requests. Wait a minute, then refresh again.');
  if (!res.ok) throw new SheetError('The sheet could not be read. Check the sheet ID, tab name and range.');
  const json = await res.json();
  return ((json.values ?? []) as unknown[][]).map(r => r.map(c => String(c ?? '').trim()));
};

// Invented rows, shown only while no OAuth client is configured. Matches the preview seed.
export const demoSheet = (): string[][] => {
  const serial = (iso: string) => String((Date.parse(`${iso}T00:00:00Z`) - Date.parse('1899-12-30T00:00:00Z')) / 86400000);
  const row = (title: string, label: string, internal: string, batch: string) => {
    const r = Array<string>(19).fill('');
    r[0] = title; r[1] = label; r[5] = 'Demo Pod'; r[15] = internal && serial(internal); r[18] = batch;
    if (internal) { r[14] = serial('2026-12-28'); r[16] = serial('2027-01-11'); r[17] = serial('2027-01-18'); }
    return r;
  };
  const header = Array.from({ length: 19 }, (_, i) => `Col ${i + 1}`);
  Object.entries({ 0: 'Title', 1: 'Trailer', 5: 'Pod', 14: 'Voice Ready', 15: 'Internal CR1', 16: 'External CR1', 17: 'Final', 18: 'Delivery Batch' })
    .forEach(([i, name]) => { header[Number(i)] = name; });
  return [
    header,
    row('Paper Lanterns', 'T1', '2026-12-31', 'B1'),
    row('Paper Lanterns', 'T2', '2027-01-05', 'B1'), // moved earlier
    row('Tidal Courier', 'T4', '2027-01-06', 'B2'), // Tracker says otherwise
    row('Tidal Courier', 'T4B', '', 'B2'), // no date
    row('Night Orchard', 'T7', '2026-12-30', 'B1'),
    row('Glass Harbor', 'T1', '2027-01-12', 'B2'),
    row('Glass Harbor', 'T2', '2027-01-14', 'B2'),
  ];
};
