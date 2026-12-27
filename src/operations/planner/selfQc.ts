// The technical self-QC the Audio Creative runs before a trailer goes to the Producer.
import type { OpsContent } from '../model';
import { CHECKLIST_SEEDS } from '../sopSeeds';

const TITLE = 'Audio Creative QC';
// Creative judgement is the Producer's QC, so that section is not asked of the creative.
const technical = (items: string[]) => {
  let skip = false;
  return items.filter(line => {
    if (line.startsWith('## ')) skip = /creative alignment/i.test(line);
    return !skip;
  });
};

export interface SelfQc { items: string[]; published: boolean; name: string }
export const selfQcOf = (content: OpsContent[]): SelfQc => {
  const live = content.find(c => c.type === 'checklist' && c.status === 'published' && c.title.trim() === TITLE);
  const items = technical(live?.items?.length ? live.items : CHECKLIST_SEEDS.find(s => s.title === TITLE)!.items!);
  return { items, published: !!live?.items?.length, name: `${TITLE} (${items.filter(x => !x.startsWith('## ')).length})` };
};
