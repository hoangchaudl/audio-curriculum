export type Step = 'Not Started' | 'WIP' | 'Done';
export interface TrackerRow {
  id: string; name: string; producer: string; animator: string; engineer: string; pic: string;
  stage: 0 | 1 | 2 | 3; due: string | null;
  info: { status: string; framelock: 'Not Started' | 'WIP' | 'Ready'; creative: Step; mix: Step; unstarted: boolean };
  lockAt: string | null; layout: Step; animate: Step; syncCut: boolean;
  booked: string[]; startedAt: string | null; logged: number;
  blocker: { stage: string; waitingOn: string } | null;
}
export const FILES: string[];
export function episodes(text: unknown): number[];
export function toRows(files: Record<string, any[]>, now?: Date): { rows: TrackerRow[]; unmatched: string[] };
