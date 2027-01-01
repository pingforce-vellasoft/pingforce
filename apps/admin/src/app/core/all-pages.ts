import { EMPTY, Observable, expand, reduce } from 'rxjs';

/**
 * Reads a cursor-paged list to its end. A page that is not full is the last
 * one; the next page starts after the last id of the page before it.
 */
export function allPages<T extends { readonly id: string }>(
  size: number,
  page: (cursor?: string) => Observable<T[]>,
): Observable<T[]> {
  return page().pipe(
    expand((rows) =>
      rows.length < size ? EMPTY : page(rows[rows.length - 1].id),
    ),
    reduce((all, rows) => [...all, ...rows], [] as T[]),
  );
}
