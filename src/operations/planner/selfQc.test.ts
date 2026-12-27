import { describe, expect, it } from 'vitest';
import { selfQcOf } from './selfQc';

describe('technical self-QC', () => {
  it('leaves creative judgement to the Producer and prefers the published checklist', () => {
    const built = selfQcOf([]);
    expect(built.published).toBe(false);
    expect(built.items[0]).toBe('## Dialogue & Creative Balance');
    const live = { type: 'checklist', status: 'published', title: 'Audio Creative QC', items: ['## Creative Alignment', 'mood', '## Export', 'naming'] };
    expect(selfQcOf([live as never])).toMatchObject({ published: true, items: ['## Export', 'naming'], name: 'Audio Creative QC (1)' });
    expect(selfQcOf([{ ...live, status: 'draft' } as never]).published).toBe(false);
  });
});
