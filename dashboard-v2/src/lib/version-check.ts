/**
 * Normalizes a semantic/display version string (e.g., "v.02.64.19", "V02.64.19") for comparison.
 */
export function normalizeVersionString(version?: string | null): string {
  if (!version) return '';
  return String(version)
    .trim()
    .toLowerCase()
    .replace(/^v\.?\s*/i, '');
}

/**
 * Returns true when a valid remote version differs from the running bundle's version.
 */
export function isNewerVersionAvailable(
  currentVersion: string,
  remoteVersion?: string | null
): boolean {
  const current = normalizeVersionString(currentVersion);
  const remote = normalizeVersionString(remoteVersion);
  if (!current || !remote) return false;
  return current !== remote;
}
