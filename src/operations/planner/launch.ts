// Launch Calendar, browser side. Reads with the signed-in person's own Google consent and
// only proposes changes; nothing is saved until they are picked.
import { addDays } from './model';
import { LaunchEvent, fetchLaunch } from './launchPlan';
import { CLIENT_ID, SheetError, googleToken } from './sheets';

export * from './launchPlan';

export const CALENDAR_ID: string = import.meta.env.VITE_LAUNCH_CALENDAR_ID ?? '';
export const LAUNCH_DEMO = !CLIENT_ID;

export const readLaunch = async (range: { from: string; to: string }): Promise<LaunchEvent[]> => {
  if (!CALENDAR_ID) throw new SheetError('The Launch Calendar is not set up yet (VITE_LAUNCH_CALENDAR_ID).');
  // The token is used for this read only: never stored.
  const { token } = await googleToken('https://www.googleapis.com/auth/calendar.readonly');
  try {
    return await fetchLaunch(token, CALENDAR_ID, range);
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 403 || status === 404) throw new SheetError('This Google account cannot read the Launch Calendar, or the Calendar API is not enabled.');
    if (status) throw new SheetError('The Launch Calendar could not be read. Try again.');
    throw new SheetError('Could not reach Google. Check the connection and try again.');
  }
};

// Invented events, shown only while no OAuth client is configured. Matches the preview seed.
export const demoLaunch = (today: string): LaunchEvent[] => [
  ['[C R1] Fog Harbor E69', 2], ['[F] Silver Tails E56', 3], ['[int C R1] Moon Ferry 1-2-3', 3], ['[C R1] Copper Nanny E14', 8], ['Team lunch', 4],
].map(([summary, days], i) => ({ id: `demo${i}`, summary: String(summary), date: addDays(today, Number(days)), time: '', link: '' }));
