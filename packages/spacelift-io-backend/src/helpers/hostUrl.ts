const HOSTNAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

/**
 * Validates that `spacelift.hostUrl` is a bare hostname (e.g. `myorg.app.spacelift.io`)
 * without a scheme, path, credentials, or whitespace.
 */
export function validateHostUrl(raw: string): string {
  const host = raw.trim();
  if (!host || !HOSTNAME_PATTERN.test(host)) {
    throw new Error(
      `Invalid spacelift.hostUrl "${raw}": provide a bare hostname such as "myorg.app.spacelift.io" without a scheme or path.`
    );
  }
  return host;
}
