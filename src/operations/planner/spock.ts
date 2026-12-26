// Spock settings and types. The change detection itself is api/_sync.js.
import { nameKey } from '../../../api/_sync.js';
import type { Person, SpockDay } from './model';

export { DEFAULT_TYPES, applyChanges, nameKey, planSync } from '../../../api/_sync.js';

// plannerMeta/spock. Aliases map a calendar name to a member id, or 'ignore'.
export interface SpockConfig {
  aliases?: Record<string, string>; types?: Record<string, string>; disabled?: boolean;
  readAt?: string; appliedAt?: string; appliedBy?: string; error?: string; stats?: Partial<Stats>;
  auto?: boolean; // the daily job may apply confirmed, non-conflicting changes
  review?: number; // changes the last daily run left for a person
}
// Offered for confirmation only, and only on an exact, unique full name.
export const suggestMember = (name: string, people: Person[]) => {
  const hits = people.filter(p => nameKey(p.name) === nameKey(name));
  return hits.length === 1 ? hits[0].id : '';
};

export interface Change {
  id: string; memberId: string; date: string; before: SpockDay | null; after: SpockDay | null;
  kind: 'add' | 'update' | 'remove' | 'missing' | 'conflict';
  selected: boolean; // false = needs a person to look first
}
export interface Unresolved { reason: 'name' | 'type' | 'half'; name: string; label: string; date: string }
export interface Stats {
  events: number; identities: number; confirmed: number; withPto: number; withWfh: number;
  unresolved: number; records: number; committed: number; from: string; to: string;
}

