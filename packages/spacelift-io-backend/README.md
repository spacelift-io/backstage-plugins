# Spacelift Backend Plugin

This backend plugin for Backstage integrates with Spacelift to provide information about your Spacelift stacks and runs.

## Installation

1. Install the plugin package in your Backstage backend:

   ```bash
   # From your Backstage root directory
   yarn --cwd packages/backend add @spacelift-io/backstage-integration-backend
   ```

2. Add the plugin to your backend in `packages/backend/src/index.ts`:

   ```ts
   // packages/backend/src/index.ts
   import { createBackend } from '@backstage/backend-defaults';

   const backend = createBackend();
   // ...
   backend.add(import('@spacelift-io/backstage-integration-backend'));
   // ...
   await backend.start();
   ```

## Configuration

To use this plugin, you need to configure it in your `app-config.yaml`.

### Per-User Authentication (OAuth)

Provide `auth.tokenEncryptionKey` (at least 32 characters) to encrypt stored per-user OAuth tokens at rest, so each Backstage user connects their own Spacelift account and requests run with that user's permissions:

```bash
openssl rand -base64 32
```

```yaml
spacelift:
  hostUrl: '<your-subdomain>.app.spacelift.io' # Your Spacelift instance hostname (WITHOUT https://)
  readOnly: false # Optional: Set to true to disable mutations (default: false)
  auth:
    tokenEncryptionKey: ${SPACELIFT_TOKEN_ENCRYPTION_KEY} # At least 32 chars; encrypts stored OAuth tokens at rest
```

Make sure to replace `<your-subdomain>` with your actual Spacelift subdomain. Requests from a user who has not connected their Spacelift account return `401` with `code: SPACELIFT_NOT_CONNECTED`.

The plugin registers itself as an OAuth client on your Spacelift account the first time a user connects. The callback URL is `<backend baseUrl>/api/spacelift-io/oauth/callback`. If your Backstage backend is served from an HTTPS host other than `localhost`, a Spacelift account admin must allow that host for OAuth redirects first.

### Read-Only Mode

You can enable read-only mode by setting `readOnly: true` in your configuration. When enabled:

- The trigger run functionality will be disabled
- Users will not be able to trigger runs from the frontend
- The backend will return a `403 Forbidden` error for any GraphQL mutation sent to `POST /graphql`
- All read operations (viewing stacks, etc.) and OAuth disconnect/logout continue to work normally

This is useful for environments where you want to provide visibility into Spacelift stacks without allowing users to trigger runs.

## Compatibility

This plugin requires:

- `@backstage/backend-plugin-api` >= 1.12.0
- `@backstage/backend-defaults` >= 0.19.1
- `@backstage/catalog-client` >= 1.16.4

It is compatible with Backstage 1.57.0 or later.

## Frontend Plugin

This backend plugin is intended to be used with the [Spacelift Frontend Plugin](https://github.com/spacelift-io/backstage-plugins/blob/main/packages/spacelift-io-frontend/README.md).

## Spacelift Documentation

For more information about Spacelift and its API, please refer to the [official Spacelift documentation](https://docs.spacelift.io/integrations/external-integrations/backstage).
