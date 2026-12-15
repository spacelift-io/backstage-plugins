import { LoggerService } from '@backstage/backend-plugin-api';

export type SpaceliftServiceCtx = {
  hostUrl: string;
  logger: LoggerService;
};

/**
 * Internal Spacelift GraphQL operations used by the OAuth lifecycle.
 * Feature queries and mutations are forwarded through POST /graphql.
 */
export type SpaceliftService = {
  logout: (accessToken: string) => Promise<void>;
};
