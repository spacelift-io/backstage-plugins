/**
 * The calling Backstage user has not connected a Spacelift account yet, or the
 * stored connection can no longer be refreshed.
 */
export class SpaceliftNotConnectedError extends Error {
  readonly status = 401;
  readonly code = 'SPACELIFT_NOT_CONNECTED';

  constructor() {
    super('Connect your Spacelift account to continue');
    this.name = 'SpaceliftNotConnectedError';
  }
}

/**
 * Failure in the Spacelift OAuth flow. `code` is either an OAuth error code
 * returned by Spacelift (for example `invalid_grant`) or a plugin error code.
 */
export class SpaceliftOAuthError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
    this.name = 'SpaceliftOAuthError';
  }
}
