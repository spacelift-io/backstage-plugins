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
    it('should fetch stacks successfully', async () => {
      const mockStacks = generateMockStacks(1);

      fetchSpy.mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => mockStacks,
      });
      const stacks = await client.getStacks();

      expect(fetchApi.fetch).toHaveBeenCalledWith(`${mockHost}/api/spacelift-io/stacks`);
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
        json: async () => ({}),
      });

      await expect(client.getStacks()).rejects.toMatchObject({
        message: 'Request failed with status 500',
        status: 500,
      });
    });
  });

  describe('triggerRun', () => {
    const stackId = 'test-stack-id';
    const mockRunResponse: TriggerRunResponse = { id: 'run-123', state: 'APPLYING' };

    it('should trigger a run successfully', async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => mockRunResponse,
      });

      const response = await client.triggerRun(stackId);

      expect(fetchApi.fetch).toHaveBeenCalledWith(
        `${mockHost}/api/spacelift-io/stacks/${stackId}/trigger`,
        expect.objectContaining({
          method: 'POST',
        })
      );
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
        json: async () => ({ error: 'Auth error' }),
      });

      await expect(client.triggerRun(stackId)).rejects.toThrow('Auth error');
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
        viewer: null,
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
