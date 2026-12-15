import { MockFetchApi, mockApis, registerMswTestHooks } from '@backstage/test-utils';
import { setupServer } from 'msw/node';
import { generateMockStacks } from '../__test__/mocks/stacks';
import { TriggerRunResponse } from '../types';
import {
  isSpaceliftNotConnectedError,
  SPACELIFT_NOT_CONNECTED_CODE,
  SpaceliftApi,
  SpaceliftApiError,
} from './SpaceliftApiClient';

const mockHost = 'https://example.spacelift.io';

const graphqlOkResponse = (body: unknown) => ({
  ok: true,
  status: 200,
  statusText: 'OK',
  headers: new Headers({ 'content-type': 'application/json' }),
  json: async () => body,
  text: async () => JSON.stringify(body),
});

describe('SpaceliftApiClient', () => {
  let client: SpaceliftApi;
  let fetchApi: MockFetchApi;
  let fetchSpy: jest.SpyInstance;
  const server = setupServer();
  registerMswTestHooks(server);

  beforeEach(() => {
    fetchApi = new MockFetchApi({});
    fetchSpy = jest.spyOn(fetchApi, 'fetch');
    client = new SpaceliftApi(mockApis.discovery({ baseUrl: mockHost }), fetchApi);
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  describe('getStacks', () => {
    it('should fetch stacks via POST /graphql', async () => {
      const mockStacks = generateMockStacks(1);

      fetchSpy.mockResolvedValueOnce(graphqlOkResponse({ data: { stacks: mockStacks } }));
      const stacks = await client.getStacks();

      const [calledUrl, init] = fetchSpy.mock.calls[0];
      expect(String(calledUrl)).toBe(`${mockHost}/api/spacelift-io/graphql`);
      expect(init.method).toBe('POST');
      expect(JSON.parse(init.body)).toMatchObject({
        operationName: 'GetStacks',
        query: expect.stringContaining('query GetStacks'),
      });
      expect(stacks).toEqual(mockStacks);
    });

    it('should throw an error if the fetch fails', async () => {
      fetchSpy.mockRejectedValueOnce(new Error('Network error'));

      await expect(client.getStacks()).rejects.toThrow('Network error');
    });

    it('should throw SpaceliftApiError with status and code if the response is not ok', async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          error: 'Connect your Spacelift account to continue',
          code: SPACELIFT_NOT_CONNECTED_CODE,
        }),
      });

      const error = await client.getStacks().catch(caught => caught);
      expect(error).toBeInstanceOf(SpaceliftApiError);
      expect(error).toMatchObject({
        message: 'Connect your Spacelift account to continue',
        status: 401,
        code: SPACELIFT_NOT_CONNECTED_CODE,
      });
      expect(isSpaceliftNotConnectedError(error)).toBe(true);
      expect(isSpaceliftNotConnectedError(new Error('other'))).toBe(false);
    });

    it('should fall back to statusText when error response is not JSON', async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
        headers: new Headers(),
        json: async () => {
          throw new SyntaxError('invalid json');
        },
      });

      await expect(client.getStacks()).rejects.toMatchObject({
        message: 'Bad Gateway',
        status: 502,
      });
    });

    it('should fall back to status code when statusText is empty', async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: '',
        headers: new Headers(),
        json: async () => ({}),
      });

      await expect(client.getStacks()).rejects.toMatchObject({
        message: 'Request failed with status 500',
        status: 500,
      });
    });

    it('should surface GraphQL errors returned with HTTP 200', async () => {
      fetchSpy.mockResolvedValueOnce(
        graphqlOkResponse({
          data: null,
          errors: [{ message: 'stack is locked' }],
        })
      );

      await expect(client.getStacks()).rejects.toMatchObject({
        message: 'stack is locked',
        status: 500,
      });
    });

    it('should map unauthorized GraphQL errors to status 403', async () => {
      fetchSpy.mockResolvedValueOnce(
        graphqlOkResponse({
          data: null,
          errors: [{ message: "unauthorized: you need 'RUN_TRIGGER' permission" }],
        })
      );

      await expect(client.getStacks()).rejects.toMatchObject({
        message: "unauthorized: you need 'RUN_TRIGGER' permission",
        status: 403,
      });
    });
  });

  describe('triggerRun', () => {
    const stackId = 'test-stack-id';
    const mockRunResponse: TriggerRunResponse = { id: 'run-123', state: 'APPLYING' };

    it('should trigger a run via POST /graphql', async () => {
      fetchSpy.mockResolvedValueOnce(graphqlOkResponse({ data: { runTrigger: mockRunResponse } }));

      const response = await client.triggerRun(stackId);

      const [calledUrl, init] = fetchSpy.mock.calls[0];
      expect(String(calledUrl)).toBe(`${mockHost}/api/spacelift-io/graphql`);
      expect(init.method).toBe('POST');
      expect(JSON.parse(init.body)).toMatchObject({
        operationName: 'TriggerRun',
        variables: { stackId },
      });
      expect(response).toEqual(mockRunResponse);
    });

    it('should throw an error if the fetch fails', async () => {
      fetchSpy.mockRejectedValueOnce(new Error('Network error'));

      await expect(client.triggerRun(stackId)).rejects.toThrow('Network error');
    });

    it('should throw an error if the response is not ok', async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ error: 'Auth error' }),
      });

      await expect(client.triggerRun(stackId)).rejects.toThrow('Auth error');
    });
  });

  describe('getViewer', () => {
    it('should fetch viewer via POST /graphql', async () => {
      const mockViewer = {
        id: 'alice',
        name: 'Alice Example',
        email: 'alice@example.com',
        admin: false,
        teams: ['platform'],
        identityProvider: 'GitHub',
        avatarURL: 'https://example.com/alice.png',
        validUntil: 1800000000,
      };
      fetchSpy.mockResolvedValueOnce(graphqlOkResponse({ data: { viewer: mockViewer } }));

      const viewer = await client.getViewer();

      const [calledUrl, init] = fetchSpy.mock.calls[0];
      expect(String(calledUrl)).toBe(`${mockHost}/api/spacelift-io/graphql`);
      expect(init.method).toBe('POST');
      expect(JSON.parse(init.body)).toMatchObject({ operationName: 'GetViewer' });
      expect(viewer).toEqual(mockViewer);
    });
  });

  describe('getOAuthStatus', () => {
    it('should return enabled and connected when OAuth is active', async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ connected: true }),
      });

      await expect(client.getOAuthStatus()).resolves.toEqual({
        enabled: true,
        connected: true,
      });
      expect(fetchApi.fetch).toHaveBeenCalledWith(`${mockHost}/api/spacelift-io/oauth/status`);
    });

    it('should return enabled false when the backend returns 404 (API key mode)', async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        json: async () => ({}),
      });

      await expect(client.getOAuthStatus()).resolves.toEqual({ enabled: false, connected: false });
    });

    it('should throw on other error responses', async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        json: async () => ({ error: 'Status error' }),
      });

      await expect(client.getOAuthStatus()).rejects.toThrow('Status error');
    });
  });

  describe('startOAuth', () => {
    it('should return the authorization URL', async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ authorizationUrl: 'https://ishdril.app.spacelift.tf/oauth2/authorize' }),
      });

      await expect(client.startOAuth()).resolves.toEqual({
        authorizationUrl: 'https://ishdril.app.spacelift.tf/oauth2/authorize',
      });
      expect(fetchApi.fetch).toHaveBeenCalledWith(`${mockHost}/api/spacelift-io/oauth/start`);
    });

    it('should throw on error responses', async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
        json: async () => ({ error: 'Registration failed' }),
      });

      await expect(client.startOAuth()).rejects.toThrow('Registration failed');
    });
  });

  describe('disconnectOAuth', () => {
    it('should post to /oauth/logout', async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: true,
        status: 204,
      });

      await expect(client.disconnectOAuth()).resolves.toBeUndefined();
      expect(fetchApi.fetch).toHaveBeenCalledWith(
        `${mockHost}/api/spacelift-io/oauth/logout`,
        expect.objectContaining({ method: 'POST' })
      );
    });

    it('should throw on error responses', async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        json: async () => ({ error: 'Logout failed' }),
      });

      await expect(client.disconnectOAuth()).rejects.toThrow('Logout failed');
    });
  });
});
