export interface Config {
  spacelift: {
    /**
     * Bare hostname of your Spacelift instance (without `https://` or path),
     * e.g. `myorg.app.spacelift.io`.
     */
    hostUrl: string;
    /**
     * If true, disables mutations (such as triggering runs). The plugin will be read-only.
     * @default false
     */
    readOnly?: boolean;
    /**
     * Per-user OAuth authentication configuration.
     */
    auth: {
      /**
       * Secret (at least 32 characters) used to encrypt stored OAuth tokens at rest.
       * Generate one with `openssl rand -base64 32`.
       * @visibility secret
       */
      tokenEncryptionKey: string;
    };
  };
}
