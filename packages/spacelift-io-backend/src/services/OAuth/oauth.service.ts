import { LoggerService } from '@backstage/backend-plugin-api';
import { z } from 'zod';
import { SpaceliftNotConnectedError, SpaceliftOAuthError } from '../../helpers/errors';
import { OAuthStore, StoredUserTokens } from './oauthStore';
import { createCodeChallenge, createCodeVerifier, createState } from './pkce';
import { TokenCipher } from './tokenCipher';

export const OAUTH_SCOPE = 'graphql:read graphql:write';
const CLIENT_NAME = 'Backstage Spacelift plugin';
const AUTHORIZATION_STATE_TTL_MS = 10 * 60 * 1000;
// Refresh slightly before expiry so a request does not reach Spacelift with a token about to expire.
const ACCESS_TOKEN_REFRESH_MARGIN_MS = 60 * 1000;

const registrationResponseSchema = z.object({ client_id: z.string().min(1) });
const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
});
const oauthErrorSchema = z.object({
  error: z.string(),
  error_description: z.string().optional(),
});

export type OAuthCallbackParams = {
  state?: string;
  code?: string;
  error?: string;
};

export type SpaceliftOAuthServiceCtx = {
  hostUrl: string;
  /** Absolute URL Spacelift redirects to after the user answers the consent screen. */
  callbackUrl: string;
  store: OAuthStore;
  cipher: TokenCipher;
  logger: LoggerService;
  fetchImpl?: typeof fetch;
};

/**
 * Per-user OAuth 2.0 connection to Spacelift (authorization code + PKCE).
 * Each Backstage user connects their own Spacelift identity, so requests run
 * with that user's permissions.
 */
export type SpaceliftOAuthService = {
  createAuthorizationUrl: (userEntityRef: string) => Promise<string>;
  completeAuthorization: (params: OAuthCallbackParams) => Promise<void>;
  getAccessToken: (userEntityRef: string) => Promise<string>;
  isConnected: (userEntityRef: string) => Promise<boolean>;
  disconnect: (userEntityRef: string) => Promise<void>;
};

const parseResponse = <TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  body: unknown
): z.infer<TSchema> => {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new SpaceliftOAuthError(
      'Spacelift returned an unexpected OAuth response',
      502,
      'invalid_response'
    );
  }
  return result.data;
};

const expiryFromNow = (expiresInSeconds: number): Date =>
  new Date(Date.now() + expiresInSeconds * 1000);

export function createSpaceliftOAuthService({
  hostUrl,
  callbackUrl,
  store,
  cipher,
  logger,
  fetchImpl = fetch,
}: SpaceliftOAuthServiceCtx): SpaceliftOAuthService {
  const baseUrl = `https://${hostUrl}`;
  const refreshesInFlight = new Map<string, Promise<string>>();
  let registrationInFlight: Promise<string> | null = null;

  // Every failed upstream call surfaces as 502: the problem is between the plugin and Spacelift.
  const callSpacelift = async (path: string, init: RequestInit): Promise<unknown> => {
    const response = await fetchImpl(`${baseUrl}${path}`, init);
    const body: unknown = await response.json().catch(() => undefined);

    if (!response.ok) {
      const parsedError = oauthErrorSchema.safeParse(body);
      const code = parsedError.success ? parsedError.data.error : 'server_error';
      const description = parsedError.success
        ? (parsedError.data.error_description ?? parsedError.data.error)
        : `HTTP ${response.status}`;
      throw new SpaceliftOAuthError(
        `Spacelift OAuth request to ${path} failed: ${description}`,
        502,
        code
      );
    }

    return body;
  };

  const isAccessTokenFresh = (tokens: StoredUserTokens): boolean =>
    tokens.accessTokenExpiresAt.getTime() - ACCESS_TOKEN_REFRESH_MARGIN_MS > Date.now();

  const decryptOrDisconnect = async (userEntityRef: string, payload: string): Promise<string> => {
    try {
      return cipher.decrypt(payload);
    } catch {
      logger.warn(
        `Stored Spacelift token could not be decrypted for ${userEntityRef}, disconnecting`
      );
      await store.deleteUserTokens(userEntityRef);
      throw new SpaceliftNotConnectedError();
    }
  };

  const requestTokens = async (params: Record<string, string>) => {
    const body = await callSpacelift('/oauth2/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams(params).toString(),
    });
    return parseResponse(tokenResponseSchema, body);
  };

  // Registers Backstage once per Spacelift host and reuses the client. Spacelift
  // clients do not expire, so re-registering on every start would pile them up.
  // Concurrent first-time connects share one in-flight registration.
  const getOrRegisterClientId = async (): Promise<string> => {
    const existing = await store.getClient(hostUrl);
    if (existing && existing.redirectUri === callbackUrl) {
      return existing.clientId;
    }

    if (registrationInFlight) {
      return registrationInFlight;
    }

    const registrationPromise = (async () => {
      const latest = await store.getClient(hostUrl);
      if (latest && latest.redirectUri === callbackUrl) {
        return latest.clientId;
      }

      logger.info(`Registering Backstage as an OAuth client on ${hostUrl}`);
      const body = await callSpacelift('/oauth2/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: CLIENT_NAME,
          redirect_uris: [callbackUrl],
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          // Public client: no secret to store. PKCE protects the code exchange instead.
          token_endpoint_auth_method: 'none',
          scope: OAUTH_SCOPE,
        }),
      });
      const registration = parseResponse(registrationResponseSchema, body);
      await store.saveClient(hostUrl, {
        clientId: registration.client_id,
        redirectUri: callbackUrl,
      });
      return registration.client_id;
    })().finally(() => {
      registrationInFlight = null;
    });

    registrationInFlight = registrationPromise;
    return registrationPromise;
  };

  const createAuthorizationUrl = async (userEntityRef: string): Promise<string> => {
    const clientId = await getOrRegisterClientId();
    const state = createState();
    const codeVerifier = createCodeVerifier();
    const now = new Date();

    await store.deleteExpiredAuthorizationStates(now);
    await store.saveAuthorizationState({
      state,
      userEntityRef,
      clientId,
      codeVerifier: cipher.encrypt(codeVerifier),
      expiresAt: new Date(now.getTime() + AUTHORIZATION_STATE_TTL_MS),
    });

    const authorizationUrl = new URL(`${baseUrl}/oauth2/authorize`);
    authorizationUrl.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: callbackUrl,
      scope: OAUTH_SCOPE,
      resource: `${baseUrl}/graphql`,
      state,
      code_challenge: createCodeChallenge(codeVerifier),
      code_challenge_method: 'S256',
    }).toString();

    return authorizationUrl.toString();
  };

  const completeAuthorization = async ({ state, code, error }: OAuthCallbackParams) => {
    // Check state before anything else, so a forged callback cannot bind a token to a user.
    if (!state) {
      throw new SpaceliftOAuthError('Missing OAuth state', 400, 'invalid_state');
    }
    const pending = await store.consumeAuthorizationState(state, new Date());
    if (!pending) {
      throw new SpaceliftOAuthError(
        'OAuth state is unknown or expired. Start the connection again from Backstage.',
        400,
        'invalid_state'
      );
    }

    if (error) {
      throw new SpaceliftOAuthError(
        `Spacelift did not grant access: ${error}`,
        400,
        'authorization_denied'
      );
    }
    if (!code) {
      throw new SpaceliftOAuthError(
        'Spacelift did not return an authorization code',
        400,
        'invalid_callback'
      );
    }

    let codeVerifier: string;
    try {
      codeVerifier = cipher.decrypt(pending.codeVerifier);
    } catch {
      throw new SpaceliftOAuthError(
        'OAuth state could not be verified. Start the connection again from Backstage.',
        400,
        'invalid_state'
      );
    }

    const tokens = await requestTokens({
      grant_type: 'authorization_code',
      code,
      redirect_uri: callbackUrl,
      client_id: pending.clientId,
      code_verifier: codeVerifier,
    });
    if (!tokens.refresh_token) {
      throw new SpaceliftOAuthError(
        'Spacelift did not return a refresh token',
        502,
        'invalid_response'
      );
    }

    await store.saveUserTokens({
      userEntityRef: pending.userEntityRef,
      clientId: pending.clientId,
      accessToken: cipher.encrypt(tokens.access_token),
      accessTokenExpiresAt: expiryFromNow(tokens.expires_in),
      refreshToken: cipher.encrypt(tokens.refresh_token),
      scope: tokens.scope,
    });
    logger.info(`Connected Spacelift account for ${pending.userEntityRef}`);
  };

  const refreshAccessToken = async (userEntityRef: string): Promise<string> => {
    const tokens = await store.getUserTokens(userEntityRef);
    if (!tokens) {
      throw new SpaceliftNotConnectedError();
    }
    // Another request may have refreshed the token while this one was queued.
    if (isAccessTokenFresh(tokens)) {
      return decryptOrDisconnect(userEntityRef, tokens.accessToken);
    }

    const currentRefreshToken = await decryptOrDisconnect(userEntityRef, tokens.refreshToken);

    try {
      const refreshed = await requestTokens({
        grant_type: 'refresh_token',
        refresh_token: currentRefreshToken,
        client_id: tokens.clientId,
      });
      // Spacelift does not rotate refresh tokens, but keep the stored one if a new one is ever returned.
      const refreshToken = refreshed.refresh_token ?? currentRefreshToken;
      const updatedTokens: StoredUserTokens = {
        userEntityRef,
        clientId: tokens.clientId,
        accessToken: cipher.encrypt(refreshed.access_token),
        accessTokenExpiresAt: expiryFromNow(refreshed.expires_in),
        refreshToken: cipher.encrypt(refreshToken),
        scope: refreshed.scope ?? tokens.scope,
      };
      await store.saveUserTokens(updatedTokens);
      return refreshed.access_token;
    } catch (error) {
      if (error instanceof SpaceliftOAuthError && error.code === 'invalid_grant') {
        // The refresh token expired or was revoked: the user has to connect again.
        logger.warn(`Spacelift refresh token rejected for ${userEntityRef}, disconnecting`);
        await store.deleteUserTokens(userEntityRef);
        throw new SpaceliftNotConnectedError();
      }
      if (error instanceof SpaceliftOAuthError && error.code === 'invalid_client') {
        // The registered client is gone on Spacelift's side. Drop it so the next connect registers again.
        logger.warn(`Spacelift OAuth client rejected on ${hostUrl}, clearing registration`);
        await store.deleteClient(hostUrl);
        await store.deleteUserTokens(userEntityRef);
        throw new SpaceliftNotConnectedError();
      }
      throw error;
    }
  };

  // Concurrent calls for the same user share one refresh, so the refresh token is used once.
  const refreshOnce = (userEntityRef: string): Promise<string> => {
    const inFlight = refreshesInFlight.get(userEntityRef);
    if (inFlight) {
      return inFlight;
    }
    const refresh = refreshAccessToken(userEntityRef).finally(() => {
      refreshesInFlight.delete(userEntityRef);
    });
    refreshesInFlight.set(userEntityRef, refresh);
    return refresh;
  };

  return {
    createAuthorizationUrl,
    completeAuthorization,
    getAccessToken: async userEntityRef => {
      const tokens = await store.getUserTokens(userEntityRef);
      if (!tokens) {
        throw new SpaceliftNotConnectedError();
      }
      if (isAccessTokenFresh(tokens)) {
        return decryptOrDisconnect(userEntityRef, tokens.accessToken);
      }
      return refreshOnce(userEntityRef);
    },
    isConnected: async userEntityRef => (await store.getUserTokens(userEntityRef)) !== undefined,
    disconnect: async userEntityRef => {
      const tokens = await store.getUserTokens(userEntityRef);
      await store.deleteUserTokens(userEntityRef);

      if (tokens && isAccessTokenFresh(tokens)) {
        const hasWriteScope = !tokens.scope || tokens.scope.split(/\s+/).includes('graphql:write');
        if (hasWriteScope) {
          try {
            const accessToken = cipher.decrypt(tokens.accessToken);
            const response = await fetchImpl(`${baseUrl}/graphql`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`,
              },
              body: JSON.stringify({ query: 'mutation Logout { logout { id } }' }),
            });
            if (!response.ok) {
              logger.warn(
                `Failed to revoke Spacelift OAuth session for ${userEntityRef}: HTTP ${response.status}`
              );
            }
          } catch (error) {
            logger.warn(
              `Failed to revoke Spacelift OAuth session for ${userEntityRef}: ${(error as Error).message}`
            );
          }
        }
      }

      logger.info(`Disconnected Spacelift account for ${userEntityRef}`);
    },
  };
}
