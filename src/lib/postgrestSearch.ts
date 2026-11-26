/**
 * Safe building blocks for user-typed search terms in PostgREST filters.
 *
 * Interpolating raw input into `.or('col.ilike.%term%')` lets a term such as
 * `x%,role.eq.ADMIN` inject extra filter clauses (commas, parentheses and dots are
 * PostgREST syntax). RLS still applies, but this widens what a caller can enumerate.
 */

/** Escape LIKE wildcards so `%` and `_` in user input match literally. */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => '\\' + c);
}

/** `%term%` pattern with wildcards in `term` neutralised. For `.ilike(col, pattern)`. */
export function containsPattern(term: string): string {
  return `%${escapeLike(term.trim())}%`;
}

/**
 * Builds the argument for `.or()` — `col1.ilike."%term%",col2.ilike."%term%"` — with the
 * value double-quoted so commas/parens/dots in `term` cannot break out of the clause.
 */
export function orContains(columns: string[], term: string): string {
  const value = containsPattern(term).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return columns.map((c) => `${c}.ilike."${value}"`).join(',');
}
