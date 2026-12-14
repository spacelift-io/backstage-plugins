import { LoggerService } from '@backstage/backend-plugin-api';
import { gql, request } from 'graphql-request';

export type ApiKeyTokenProviderCtx = {
  hostUrl: string;
  apiKey: string;
  apiSecret: string;
  logger: LoggerService;
};

export type ApiKeyTokenProvider = {
  getToken: () => Promise<string>;
};

export function createApiKeyTokenProvider({
  hostUrl,
  apiKey,
  apiSecret,
  logger,
}: ApiKeyTokenProviderCtx): ApiKeyTokenProvider {
  const apiUrl = `https://${hostUrl}/graphql`;
  let apiToken: string | null = null;
  let tokenExpiry: Date | null = null;
  let inFlight: Promise<string> | null = null;

  const fetchToken = async (): Promise<string> => {
    logger.info('Fetching new API token');

    const getSpaceliftTokenMutation = gql`
      mutation GetSpaceliftToken($apiKey: ID!, $apiSecret: String!) {
        apiKeyUser(id: $apiKey, secret: $apiSecret) {
          id
          jwt
        }
      }
    `;

    try {
      const response = await request<{ apiKeyUser: { jwt: string } }>(
        apiUrl,
        getSpaceliftTokenMutation,
        {
          apiKey,
          apiSecret,
        }
      );
      apiToken = response.apiKeyUser.jwt;
      // Tokens are short-lived, set expiry to 1 minute from now
      tokenExpiry = new Date(new Date().getTime() + 60 * 1000);
      logger.info('New API token fetched and cached');
      return apiToken;
    } catch (error) {
      logger.error('Error fetching JWT:', error as Error);
      apiToken = null;
      tokenExpiry = null;
      throw new Error(
        `Failed to authenticate with Spacelift API: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`
      );
    }
  };

  const getToken = async (): Promise<string> => {
    if (apiToken && tokenExpiry && new Date() < tokenExpiry) {
      logger.info('Using cached API token');
      return apiToken;
    }

    if (apiToken && tokenExpiry && new Date() >= tokenExpiry) {
      logger.info('Cached API token expired, clearing cache');
      apiToken = null;
      tokenExpiry = null;
    }

    if (inFlight) {
      return inFlight;
    }

    inFlight = fetchToken().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };

  return { getToken };
}
