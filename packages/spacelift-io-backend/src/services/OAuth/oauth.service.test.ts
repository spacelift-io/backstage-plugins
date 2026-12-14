import { mockServices, TestDatabases } from '@backstage/backend-test-utils';
import path from 'path';
import { SpaceliftNotConnectedError, SpaceliftOAuthError } from '../../helpers/errors';
import { createSpaceliftOAuthService, SpaceliftOAuthService } from './oauth.service';
import { createOAuthStore, OAuthStore, StoredUserTokens } from './oauthStore';
import { createCodeChallenge } from './pkce';
import { createTokenCipher } from './tokenCipher';

const migrationsDir = path.resolve(__dirname, '../../../migrations');
const databases = TestDatabases.create({ ids: ['SQLITE_3'] });

const hostUrl = 'ishdril.app.spacelift.tf';
const callbackUrl = 'http://localhost:7007/api/spacelift-io/oauth/callback';
const userEntityRef = 'user:default/alice';
const cipher = createTokenCipher('test-encryption-secret');

const jsonResponse = (status: number, body: unknown) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as unknown as Response;

const registrationBody = { client_id: 'client-1' };
const tokenBody = (overrides: Record<string, unknown> = {}) => ({
  access_token: 'access-1',
  token_type: 'Bearer',
  expires_in: 36000,
  refresh_token: 'refresh-1',
  scope: 'graphql:read graphql:write',
  ...overrides,
});

describe('createSpaceliftOAuthService', () => {
  let store: OAuthStore;
  let fetchImpl: jest.Mock;
  let service: SpaceliftOAuthService;
  const logger = mockServices.logger.mock();

  const formBodyOfCall = (callIndex: number) =>
    new URLSearchParams(fetchImpl.mock.calls[callIndex][1].body as string);

  // Starts a connection, registering the client on the first call.
  const startConnection = async () => {
    fetchImpl.mockResolvedValueOnce(jsonResponse(201, registrationBody));
    const authorizationUrl = await service.createAuthorizationUrl(userEntityRef);
    return new URL(authorizationUrl).searchParams;
  };

  const connect = async (overrides: Record<string, unknown> = {}) => {
    const params = await startConnection();
    fetchImpl.mockResolvedValueOnce(jsonResponse(200, tokenBody(overrides)));
    await service.completeAuthorization({ state: params.get('state') as string, code: 'code-1' });
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    store = await createOAuthStore({ knex: await databases.init('SQLITE_3'), migrationsDir });
    fetchImpl = jest.fn();
    service = createSpaceliftOAuthService({
      hostUrl,
      callbackUrl,
      store,
      cipher,
      logger,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
  });

  describe('createAuthorizationUrl', () => {
    it('should register a public client once and point the user at the authorize endpoint', async () => {
      const params = await startConnection();

      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(fetchImpl).toHaveBeenCalledWith(
        `https://${hostUrl}/oauth2/register`,
        expect.objectContaining({ method: 'POST' })
      );
      expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({
        client_name: 'Backstage Spacelift plugin',
        redirect_uris: [callbackUrl],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        scope: 'graphql:read graphql:write',
      });
      expect(params.get('client_id')).toEqual('client-1');
      expect(params.get('response_type')).toEqual('code');
      expect(params.get('redirect_uri')).toEqual(callbackUrl);
      expect(params.get('scope')).toEqual('graphql:read graphql:write');
      expect(params.get('resource')).toEqual(`https://${hostUrl}/graphql`);
      expect(params.get('code_challenge_method')).toEqual('S256');
      expect(params.get('state')).toBeTruthy();
      expect(params.get('code_challenge')).toMatch(/^[A-Za-z0-9\-_]{43}$/);
    });

    it('should store code_verifier encrypted in oauth_states', async () => {
      const params = await startConnection();
      const state = params.get('state') as string;
      const stored = await store.consumeAuthorizationState(state, new Date());

      expect(stored?.codeVerifier).toMatch(/^[^.]+\.[^.]+\.[^.]+$/);
      expect(cipher.decrypt(stored!.codeVerifier)).toMatch(/^[A-Za-z0-9\-_]{43}$/);
    });

    it('should reuse the registered client for later connections', async () => {
      await startConnection();
      fetchImpl.mockClear();

      const params = await service.createAuthorizationUrl(userEntityRef).then(
        url => new URL(url).searchParams
      );

      expect(fetchImpl).not.toHaveBeenCalled();
      expect(params.get('client_id')).toEqual('client-1');
    });

    it('should deduplicate concurrent first-time client registrations', async () => {
      let resolveRegister!: (value: Response) => void;
      fetchImpl.mockImplementationOnce(
        () =>
          new Promise<Response>(resolve => {
            resolveRegister = resolve;
          })
      );

      const first = service.createAuthorizationUrl('user:default/alice');
      const second = service.createAuthorizationUrl('user:default/bob');

      // Let both calls pass the initial store lookup before resolving registration.
      await new Promise(resolve => setImmediate(resolve));
      resolveRegister(jsonResponse(201, { client_id: 'shared-client' }));

      const [firstUrl, secondUrl] = await Promise.all([first, second]);

      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(new URL(firstUrl).searchParams.get('client_id')).toEqual('shared-client');
      expect(new URL(secondUrl).searchParams.get('client_id')).toEqual('shared-client');
    });

    it('should register again when the callback URL changed', async () => {
      await startConnection();
      service = createSpaceliftOAuthService({
        hostUrl,
        callbackUrl: 'https://backstage.example.com/api/spacelift-io/oauth/callback',
        store,
        cipher,
        logger,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      fetchImpl.mockResolvedValueOnce(jsonResponse(201, { client_id: 'client-2' }));

      const params = await service.createAuthorizationUrl(userEntityRef).then(
        url => new URL(url).searchParams
      );

      expect(params.get('client_id')).toEqual('client-2');
    });

    it('should fail with a 502 when registration is rejected', async () => {
      fetchImpl.mockResolvedValueOnce(
        jsonResponse(400, { error: 'invalid_redirect_uri', error_description: 'not allowed' })
      );

      await expect(service.createAuthorizationUrl(userEntityRef)).rejects.toMatchObject({
        status: 502,
        code: 'invalid_redirect_uri',
        message: expect.stringContaining('not allowed'),
      });
    });

    it('should fail with a 502 when the registration response has no client_id', async () => {
      fetchImpl.mockResolvedValueOnce(jsonResponse(201, {}));

      await expect(service.createAuthorizationUrl(userEntityRef)).rejects.toMatchObject({
        status: 502,
        code: 'invalid_response',
      });
    });

    it('should describe a non-JSON error response by its HTTP status', async () => {
      fetchImpl.mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => {
          throw new SyntaxError('not json');
        },
      } as unknown as Response);

      await expect(service.createAuthorizationUrl(userEntityRef)).rejects.toMatchObject({
        status: 502,
        code: 'server_error',
        message: expect.stringContaining('HTTP 503'),
      });
    });
  });

  describe('completeAuthorization', () => {
    it('should reject a callback when the stored code_verifier cannot be decrypted', async () => {
      const params = await startConnection();
      const rotatedService = createSpaceliftOAuthService({
        hostUrl,
        callbackUrl,
        store,
        cipher: createTokenCipher('a-different-encryption-key'),
        logger,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });

      await expect(
        rotatedService.completeAuthorization({
          state: params.get('state') as string,
          code: 'code-1',
        })
      ).rejects.toMatchObject({ status: 400, code: 'invalid_state' });
    });

    it('should exchange the code with PKCE and store the user tokens encrypted', async () => {
      const params = await startConnection();
      fetchImpl.mockResolvedValueOnce(jsonResponse(200, tokenBody()));

      await service.completeAuthorization({ state: params.get('state') as string, code: 'code-1' });

      const tokenRequest = formBodyOfCall(1);
      expect(fetchImpl.mock.calls[1][0]).toEqual(`https://${hostUrl}/oauth2/token`);
      expect(fetchImpl.mock.calls[1][1].headers).toEqual(
        expect.objectContaining({ 'Content-Type': 'application/x-www-form-urlencoded' })
      );
      expect(tokenRequest.get('grant_type')).toEqual('authorization_code');
      expect(tokenRequest.get('code')).toEqual('code-1');
      expect(tokenRequest.get('redirect_uri')).toEqual(callbackUrl);
      expect(tokenRequest.get('client_id')).toEqual('client-1');
      // The verifier sent to the token endpoint must match the challenge sent to authorize.
      expect(createCodeChallenge(tokenRequest.get('code_verifier') as string)).toEqual(
        params.get('code_challenge')
      );

      await expect(service.isConnected(userEntityRef)).resolves.toBe(true);
      const stored = await store.getUserTokens(userEntityRef);
      expect(stored?.accessToken).not.toContain('access-1');
      expect(stored?.refreshToken).not.toContain('refresh-1');
      expect(cipher.decrypt(stored?.accessToken as string)).toEqual('access-1');
      expect(cipher.decrypt(stored?.refreshToken as string)).toEqual('refresh-1');
    });

    it('should reject a callback without state', async () => {
      await expect(service.completeAuthorization({ code: 'code-1' })).rejects.toMatchObject({
        status: 400,
        code: 'invalid_state',
      });
    });

    it('should reject a state that was never issued', async () => {
      await expect(
        service.completeAuthorization({ state: 'forged', code: 'code-1' })
      ).rejects.toMatchObject({ status: 400, code: 'invalid_state' });
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('should reject a replayed state', async () => {
      const params = await startConnection();
      fetchImpl.mockResolvedValueOnce(jsonResponse(200, tokenBody()));
      const state = params.get('state') as string;
      await service.completeAuthorization({ state, code: 'code-1' });

      await expect(service.completeAuthorization({ state, code: 'code-1' })).rejects.toMatchObject({
        code: 'invalid_state',
      });
    });

    it('should consume the state when Spacelift reports the user denied access', async () => {
      const params = await startConnection();
      const state = params.get('state') as string;

      await expect(
        service.completeAuthorization({ state, error: 'access_denied' })
      ).rejects.toMatchObject({ status: 400, code: 'authorization_denied' });
      await expect(service.completeAuthorization({ state, code: 'code-1' })).rejects.toMatchObject({
        code: 'invalid_state',
      });
    });

    it('should reject a valid state without an authorization code', async () => {
      const params = await startConnection();

      await expect(
        service.completeAuthorization({ state: params.get('state') as string })
      ).rejects.toMatchObject({ status: 400, code: 'invalid_callback' });
    });

    it('should fail when the token response has no refresh token', async () => {
      const params = await startConnection();
      fetchImpl.mockResolvedValueOnce(jsonResponse(200, tokenBody({ refresh_token: undefined })));

      await expect(
        service.completeAuthorization({ state: params.get('state') as string, code: 'code-1' })
      ).rejects.toMatchObject({ status: 502, code: 'invalid_response' });
      await expect(service.isConnected(userEntityRef)).resolves.toBe(false);
    });

    it('should surface a token endpoint error as a 502 with its OAuth code', async () => {
      const params = await startConnection();
      fetchImpl.mockResolvedValueOnce(
        jsonResponse(400, { error: 'invalid_grant', error_description: 'code expired' })
      );

      const error = await service
        .completeAuthorization({ state: params.get('state') as string, code: 'code-1' })
        .catch(caught => caught);

      expect(error).toBeInstanceOf(SpaceliftOAuthError);
      expect(error).toMatchObject({ status: 502, code: 'invalid_grant' });
    });
  });

  describe('getAccessToken', () => {
    it('should throw SpaceliftNotConnectedError when the user never connected', async () => {
      await expect(service.getAccessToken(userEntityRef)).rejects.toThrow(
        SpaceliftNotConnectedError
      );
    });

    it('should return the stored access token without calling Spacelift while it is fresh', async () => {
      await connect();
      fetchImpl.mockClear();

      await expect(service.getAccessToken(userEntityRef)).resolves.toEqual('access-1');
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('should refresh an expired access token and keep the refresh token', async () => {
      await connect({ expires_in: 1 });
      fetchImpl.mockResolvedValueOnce(
        jsonResponse(200, { access_token: 'access-2', token_type: 'Bearer', expires_in: 36000 })
      );

      await expect(service.getAccessToken(userEntityRef)).resolves.toEqual('access-2');

      const refreshRequest = formBodyOfCall(fetchImpl.mock.calls.length - 1);
      expect(refreshRequest.get('grant_type')).toEqual('refresh_token');
      expect(refreshRequest.get('refresh_token')).toEqual('refresh-1');
      expect(refreshRequest.get('client_id')).toEqual('client-1');

      const stored = await store.getUserTokens(userEntityRef);
      expect(cipher.decrypt(stored?.accessToken as string)).toEqual('access-2');
      expect(cipher.decrypt(stored?.refreshToken as string)).toEqual('refresh-1');
    });

    it('should reuse a token refreshed by another request while this one was queued', async () => {
      await connect({ expires_in: 1 });
      const stale = await store.getUserTokens(userEntityRef);
      const fresh = {
        ...(stale as StoredUserTokens),
        accessToken: cipher.encrypt('access-fresh'),
        accessTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      };
      jest
        .spyOn(store, 'getUserTokens')
        .mockResolvedValueOnce(stale)
        .mockResolvedValueOnce(fresh);
      fetchImpl.mockClear();

      await expect(service.getAccessToken(userEntityRef)).resolves.toEqual('access-fresh');
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('should throw SpaceliftNotConnectedError when the connection is removed mid-refresh', async () => {
      await connect({ expires_in: 1 });
      const stale = await store.getUserTokens(userEntityRef);
      jest
        .spyOn(store, 'getUserTokens')
        .mockResolvedValueOnce(stale)
        .mockResolvedValueOnce(undefined);
      fetchImpl.mockClear();

      await expect(service.getAccessToken(userEntityRef)).rejects.toThrow(
        SpaceliftNotConnectedError
      );
      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('should share a single refresh between concurrent calls', async () => {
      await connect({ expires_in: 1 });
      fetchImpl.mockClear();
      fetchImpl.mockResolvedValue(
        jsonResponse(200, { access_token: 'access-2', token_type: 'Bearer', expires_in: 36000 })
      );

      const tokens = await Promise.all([
        service.getAccessToken(userEntityRef),
        service.getAccessToken(userEntityRef),
        service.getAccessToken(userEntityRef),
      ]);

      expect(tokens).toEqual(['access-2', 'access-2', 'access-2']);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    it('should disconnect the user when Spacelift rejects the refresh token', async () => {
      await connect({ expires_in: 1 });
      fetchImpl.mockResolvedValueOnce(
        jsonResponse(400, { error: 'invalid_grant', error_description: 'expired' })
      );

      await expect(service.getAccessToken(userEntityRef)).rejects.toThrow(
        SpaceliftNotConnectedError
      );
      await expect(service.isConnected(userEntityRef)).resolves.toBe(false);
    });

    it('should clear the client registration when Spacelift rejects the client', async () => {
      await connect({ expires_in: 1 });
      fetchImpl.mockResolvedValueOnce(
        jsonResponse(401, { error: 'invalid_client', error_description: 'unknown client' })
      );

      await expect(service.getAccessToken(userEntityRef)).rejects.toThrow(
        SpaceliftNotConnectedError
      );
      await expect(store.getClient(hostUrl)).resolves.toBeUndefined();
      await expect(service.isConnected(userEntityRef)).resolves.toBe(false);
    });

    it('should keep the connection and fail with a 502 on other refresh errors', async () => {
      await connect({ expires_in: 1 });
      fetchImpl.mockResolvedValueOnce(jsonResponse(500, {}));

      await expect(service.getAccessToken(userEntityRef)).rejects.toMatchObject({
        status: 502,
        code: 'server_error',
      });
      await expect(service.isConnected(userEntityRef)).resolves.toBe(true);
    });

    it('should disconnect and throw SpaceliftNotConnectedError when tokens cannot be decrypted', async () => {
      await connect();

      const rotatedService = createSpaceliftOAuthService({
        hostUrl,
        callbackUrl,
        store,
        cipher: createTokenCipher('a-different-encryption-key'),
        logger,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });

      await expect(rotatedService.getAccessToken(userEntityRef)).rejects.toThrow(
        SpaceliftNotConnectedError
      );
      await expect(rotatedService.isConnected(userEntityRef)).resolves.toBe(false);
    });
  });

  describe('isConnected and disconnect', () => {
    it('should report the connection status, revoke via logout mutation, and remove tokens on disconnect', async () => {
      await expect(service.isConnected(userEntityRef)).resolves.toBe(false);

      await connect();
      fetchImpl.mockClear();
      fetchImpl.mockResolvedValueOnce(jsonResponse(200, { data: { logout: { id: 'sess-1' } } }));
      await expect(service.isConnected(userEntityRef)).resolves.toBe(true);

      await service.disconnect(userEntityRef);
      await expect(service.isConnected(userEntityRef)).resolves.toBe(false);
      await expect(service.getAccessToken(userEntityRef)).rejects.toThrow(
        SpaceliftNotConnectedError
      );
      expect(fetchImpl).toHaveBeenCalledWith(`https://${hostUrl}/graphql`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer access-1',
        },
        body: JSON.stringify({ query: 'mutation Logout { logout { id } }' }),
      });
    });

    it('should skip remote logout when token only has graphql:read scope', async () => {
      await connect({ scope: 'graphql:read' });
      fetchImpl.mockClear();

      await service.disconnect(userEntityRef);

      expect(fetchImpl).not.toHaveBeenCalled();
      await expect(service.isConnected(userEntityRef)).resolves.toBe(false);
    });

    it('should still disconnect locally when remote logout returns an HTTP error', async () => {
      await connect();
      fetchImpl.mockClear();
      fetchImpl.mockResolvedValueOnce(jsonResponse(500, {}));

      await service.disconnect(userEntityRef);
      await expect(service.isConnected(userEntityRef)).resolves.toBe(false);
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('HTTP 500'));
    });

    it('should still disconnect locally when remote logout throws a network error', async () => {
      await connect();
      fetchImpl.mockClear();
      fetchImpl.mockRejectedValueOnce(new Error('network down'));

      await service.disconnect(userEntityRef);
      await expect(service.isConnected(userEntityRef)).resolves.toBe(false);
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('network down'));
    });
  });
});
