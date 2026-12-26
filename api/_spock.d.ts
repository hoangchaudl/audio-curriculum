export interface SpockEvent {
  key: string; name: string; type: string; label: string;
  half: 'am' | 'pm' | 'full' | 'unclear'; date: string; cancelled?: boolean;
}
export function parseSummary(summary: unknown): { name: string; type: string; label: string; half: '' | 'am' | 'pm' };
export function parseCalendar(ics: string, window: { from: string; to: string }): Promise<SpockEvent[]>;
export function feedWindow(now?: Date): { from: string; to: string };
