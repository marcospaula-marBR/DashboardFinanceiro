/**
 * Normalizes text for case-insensitive and accent-insensitive comparisons/search.
 */
export function normalizeSearchText(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Checks if a candidate string matches a query ignoring casing, diacritics, and repeated whitespace.
 */
export function matchesNormalizedQuery(
  haystackValue?: string | null,
  query?: string | null
): boolean {
  const q = normalizeSearchText(query);
  if (!q) return true;
  return normalizeSearchText(haystackValue).includes(q);
}
