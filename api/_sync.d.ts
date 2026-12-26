import type { Board, SpockDay, Write } from '../src/operations/planner/model';
import type { SpockEvent } from './_spock.js';
import type { Change, SpockConfig, Stats, Unresolved } from '../src/operations/planner/spock';

export const DEFAULT_TYPES: Record<string, 'pto' | 'wfh' | 'holiday' | 'ignore'>;
export function nameKey(name: string): string;
export function planSync(board: Board, events: SpockEvent[], config: SpockConfig, since?: string): {
  changes: Change[]; unresolved: Unresolved[]; stats: Stats; months: Record<string, { pto: number; wfh: number }>;
};
export function applyChanges(board: Board, changes: Change[]): Write[];
export type { SpockDay };
