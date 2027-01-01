import { describe, expect, it } from 'vitest';
import { firstValueFrom, of } from 'rxjs';
import { allPages } from './all-pages';

const people = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `e${i}` }));

/** A list that answers like the API: `size` rows after the cursor. */
function list(count: number, size: number) {
  const cursors: (string | undefined)[] = [];
  const page = (cursor?: string) => {
    cursors.push(cursor);
    const rows = people(count);
    const from = cursor ? rows.findIndex((r) => r.id === cursor) + 1 : 0;
    return of(rows.slice(from, from + size));
  };
  return { page, cursors };
}

describe('allPages', () => {
  it('returns every row, in order, past the first page', async () => {
    const { page, cursors } = list(5, 2);
    expect(await firstValueFrom(allPages(2, page))).toEqual(people(5));
    expect(cursors).toEqual([undefined, 'e1', 'e3']);
  });

  it('stops after an empty page when the last one was full', async () => {
    const { page } = list(4, 2);
    expect(await firstValueFrom(allPages(2, page))).toEqual(people(4));
  });

  it('asks once for a short list', async () => {
    const { page, cursors } = list(1, 2);
    expect(await firstValueFrom(allPages(2, page))).toEqual(people(1));
    expect(cursors).toHaveLength(1);
  });
});
