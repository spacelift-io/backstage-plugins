# Backstage Plugins for Spacelift

This repository contains Backstage plugins designed to integrate with [Spacelift](https://spacelift.io/), a sophisticated CI/CD platform for Infrastructure-as-Code.

These plugins allow you to view and interact with your Spacelift stacks and runs directly within your Backstage instance.

## Available Plugins

This monorepo hosts the following plugins:

- **[Spacelift Backend Plugin](./packages/spacelift-io-backend/README.md)**: Handles communication with the Spacelift API and provides data to the frontend. Published as `@spacelift-io/backstage-integration-backend`.
  - [View README](./packages/spacelift-io-backend/README.md)
- **[Spacelift Frontend Plugin](./packages/spacelift-io-frontend/README.md)**: Provides the user interface components to display Spacelift information within Backstage. Published as `@spacelift-io/backstage-integration-frontend`.
  - [View README](./packages/spacelift-io-frontend/README.md)

## Overview

The **Spacelift Backend Plugin** is responsible for:

- Authenticating with the Spacelift API using your credentials.
- Fetching data about your stacks (e.g., status, branch, last run).
- Proxying requests from the frontend to the Spacelift API.

The **Spacelift Frontend Plugin** provides:

- A dedicated page within Backstage to list and view your Spacelift stacks.
- Information about recent runs for each stack.
- Links to directly access your resources in Spacelift.

![frontend plugin sample](./docs/backstage-integration-plugin.png)

## Getting Started

To use these plugins, you will need to install and configure both the backend and frontend packages in your Backstage application. Detailed instructions can be found in the respective README files linked above.

### Prerequisites

- A running Backstage instance with a configured database (used to store encrypted per-user OAuth tokens).
- A Spacelift account.

### Configuration Summary

You will need to add the following configuration to your `app-config.yaml`:

```yaml
spacelift:
  hostUrl: '<your-subdomain>.app.spacelift.io' # Your Spacelift instance hostname (WITHOUT https://)
  readOnly: false # Optional: Set to true to disable trigger functionality / mutations (default: false)
  auth:
    tokenEncryptionKey: ${SPACELIFT_TOKEN_ENCRYPTION_KEY} # At least 32 chars; encrypts stored OAuth tokens at rest
```

Refer to the individual plugin READMEs for more specific installation and configuration steps.

### Read-Only Mode

Both plugins support a `readOnly` configuration option that disables the ability to trigger runs. When enabled:

- The trigger run button is hidden in the frontend UI
- The backend API returns `403 Forbidden` for any GraphQL mutation sent to `POST /graphql`
- All read operations (viewing stacks, status, etc.) and OAuth disconnect/logout continue to work normally

This is useful for providing visibility into Spacelift stacks without allowing users to trigger runs. Set `readOnly: true` in your `app-config.yaml` to enable this mode.

### Authentication & Permissions

These plugins use **per-user OAuth 2.0 (with PKCE)**. Each Backstage user connects their own Spacelift account (from the Spacelift page or Backstage **Settings → Spacelift**), and every request runs with that user's own Spacelift permissions.

- Users only see stacks their Spacelift account has access to.
- Stack run trigger actions are only enabled for stacks where the user has write access (`canWrite`).
- OAuth tokens are encrypted at rest in the Backstage backend database using `spacelift.auth.tokenEncryptionKey`.

## Project Structure

This project is organized as a monorepo with separate packages for the backend and frontend plugins:

```txt
backstage-plugins/
├── docs/                         # Documentation resources
├── packages/
│   ├── spacelift-io-backend/     # Backend plugin package
│   │   ├── migrations/           # Database migrations for OAuth storage
│   │   ├── src/
│   │   │   └── services/         # Backend services
│   │   │       ├── OAuth/        # Per-user OAuth 2.0 + PKCE & encrypted token store
│   │   │       └── Spacelift/    # Spacelift GraphQL passthrough & logout service
│   │   └── package.json          # Backend package manifest
│   │
│   └── spacelift-io-frontend/    # Frontend plugin package
│       ├── src/
│       │   ├── api/              # GraphQL & OAuth API client
│       │   ├── components/       # React components (Stacks, Settings, Connect prompt)
│       │   ├── graphql/          # GraphQL queries and mutations
│       │   └── hooks/            # React hooks (auth, stack polling, trigger runs)
│       └── package.json          # Frontend package manifest
└── package.json                  # Root package manifest
```

### Architecture

The frontend communicates with the backend via a GraphQL passthrough (`POST /graphql`) and OAuth endpoints (`/oauth/*`), and the backend forwards authenticated GraphQL requests to Spacelift on behalf of the signed-in user:

![Plugins Architecture](./docs/plugins-architecture.png)

_Note: The architecture diagram source is available as a DrawIO file in the [docs directory](./docs/plugins-architecture.drawio)._

#### Key Components

1. **Frontend Plugin**:

   - UI components for displaying Spacelift stacks and managing the user's Spacelift connection in Backstage Settings
   - GraphQL & OAuth API client for communicating with the backend plugin
   - React hooks for per-user OAuth, data fetching with automatic polling, and triggering runs

2. **Backend Plugin**:

   - Express router handling `POST /graphql` passthrough (with `readOnly` mutation enforcement) and `/oauth/*` endpoints
   - Per-user OAuth 2.0 + PKCE flow with encrypted token storage and automatic refresh
   - Request validation and error handling

3. **Data Flow**:
   - User connects their Spacelift account via OAuth 2.0 + PKCE
   - Frontend sends GraphQL queries/mutations to the backend `POST /graphql` endpoint
   - Backend loads (and refreshes if needed) the user's OAuth token and forwards the request to Spacelift
   - Frontend polls for stack updates every 10 seconds

## Contribution

Contributions are welcome! Please open an issue to discuss potential changes.

## Compatibility

These plugins are compatible with:

| Plugin   | Backstage Compatibility                                                                                     |
| -------- | ----------------------------------------------------------------------------------------------------------- |
| Frontend | Requires Backstage `@backstage/core-components` >= 0.18.16, `@backstage/frontend-plugin-api` >= 1.0.0       |
| Backend  | Requires Backstage `@backstage/backend-plugin-api` >= 1.12.0                                                |

We recommend using these plugins with Backstage version 1.57.0 or later to ensure full compatibility.

## License

This project is licensed under the MIT License - see the [LICENSE](./LICENSE) file for details.
