export interface Config {
  spacelift: {
    hostUrl: string;
    /**
     * If true, disables the ability to trigger runs. The plugin will be read-only.
     * @default false
     */
    readOnly?: boolean;
    /**
     * Authentication configuration. Provide `tokenEncryptionKey` for per-user OAuth
     * (recommended), or `apiKey` and `apiSecret` for legacy shared API key mode.
     */
    auth: {
      /**
       * Secret used to encrypt stored OAuth tokens at rest. Enables per-user OAuth mode.
       * @visibility secret
       */
      tokenEncryptionKey?: string;
      /**
       * ID of the Spacelift API key. Enables legacy shared API key mode when paired with `apiSecret`.
       */
      apiKey?: string;
      /**
       * Secret of the Spacelift API key. Enables legacy shared API key mode when paired with `apiKey`.
       * @visibility secret
       */
      apiSecret?: string;
    };
  };
}
