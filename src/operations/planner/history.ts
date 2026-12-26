// Adapter for the self-reported title history file, kept for later allocation
// suggestions. Not used by the planner and never bundled with real data.
// History says nothing about skill, hours, current work or ownership.
import { slug } from './model';

export interface HistoryRecord { member: string; title: string; format?: string; genre?: string }
export interface Experience {
  memberId: string; titleId: string; title: string;
  format: 'episode' | 'trailer' | 'pilot' | 'sfx' | 'unknown';
  genreTags: string[];
}

// One source cell can carry several formats ("Episode + Trailer"): one record, both searchable.
export const formatOf = (f = ''): Experience['format'][] => {
  const v = f.toLowerCase();
  const found = (['episode', 'trailer', 'pilot', 'sfx'] as const).filter(x => v.includes(x));
  return found.length ? found : ['unknown'];
};

export const genresOf = (genre = '') => [...new Set(genre.split('|').map(g => g.trim()).filter(Boolean))];

// `memberIds` maps an exact name to the account a planner approved. Anything else is reported, never guessed.
export const readHistory = (records: HistoryRecord[], memberIds: Record<string, string>) => {
  const experience: Experience[] = [];
  const unmatched = new Set<string>();
  for (const r of records) {
    const memberId = memberIds[r.member];
    if (!memberId) { unmatched.add(r.member); continue; }
    const genreTags = genresOf(r.genre);
    for (const format of formatOf(r.format)) experience.push({ memberId, titleId: slug(r.title), title: r.title, format, genreTags });
  }
  return { experience, unmatched: [...unmatched] };
};

export const titlesPerGenre = (experience: Experience[]) => {
  const seen = new Map<string, Set<string>>();
  for (const e of experience) for (const g of e.genreTags) seen.set(g, (seen.get(g) ?? new Set()).add(e.titleId));
  return Object.fromEntries([...seen].map(([g, s]) => [g, s.size]));
};
