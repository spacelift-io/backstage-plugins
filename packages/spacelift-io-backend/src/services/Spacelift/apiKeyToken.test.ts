import { mockServices } from '@backstage/backend-test-utils';
import { request } from 'graphql-request';
import { createApiKeyTokenProvider } from './apiKeyToken';

jest.mock('graphql-request', () => ({
  request: jest.fn(),
  gql: jest.fn(query => query),
}));

const mockLogger = mockServices.logger.mock();

const hostUrl = 'test.spacelift.io';
const apiKey = 'test-key';
const apiSecret = 'test-secret';
const endpoint = `https://${hostUrl}/graphql`;

const createProvider = () => createApiKeyTokenProvider({ hostUrl, apiKey, apiSecret, logger: mockLogger });

describe('createApiKeyTokenProvider', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should fetch a new token when none is cached', async () => {
    (request as jest.Mock).mockResolvedValueOnce({ apiKeyUser: { jwt: 'new-jwt-token' } });

    const token = await createProvider().getToken();

    expect(token).toEqual('new-jwt-token');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      endpoint,
      expect.arrayContaining([expect.stringContaining('mutation GetSpaceliftToken')]),
      { apiKey, apiSecret }
    );
  });

  it('should reuse the cached token while it is valid', async () => {
    (request as jest.Mock).mockResolvedValueOnce({ apiKeyUser: { jwt: 'cached-jwt-token' } });
    const provider = createProvider();

    await provider.getToken();
    const secondToken = await provider.getToken();

    expect(secondToken).toEqual('cached-jwt-token');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('should re-fetch the token once the cached one has expired', async () => {
    jest.useFakeTimers();
    (request as jest.Mock).mockResolvedValueOnce({ apiKeyUser: { jwt: 'expiring-jwt-token' } });
    (request as jest.Mock).mockResolvedValueOnce({ apiKeyUser: { jwt: 'new-after-expiry-token' } });
    const provider = createProvider();

    await provider.getToken();
    jest.advanceTimersByTime(70 * 1000);
    const freshToken = await provider.getToken();

    expect(freshToken).toEqual('new-after-expiry-token');
    expect(request).toHaveBeenCalledTimes(2);
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('should share a single in-flight request for concurrent callers', async () => {
    let resolveRequest!: (value: { apiKeyUser: { jwt: string } }) => void;
    (request as jest.Mock).mockReturnValueOnce(
      new Promise(resolve => {
        resolveRequest = resolve;
      })
    );
    const provider = createProvider();

    const first = provider.getToken();
    const second = provider.getToken();
    resolveRequest({ apiKeyUser: { jwt: 'shared-jwt' } });

    await expect(Promise.all([first, second])).resolves.toEqual(['shared-jwt', 'shared-jwt']);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('should throw a descriptive error when token fetching fails', async () => {
    (request as jest.Mock).mockRejectedValueOnce(new Error('Failed to fetch token'));
    await expect(createProvider().getToken()).rejects.toThrow(
      'Failed to authenticate with Spacelift API: Failed to fetch token'
    );

    (request as jest.Mock).mockRejectedValueOnce('Failed with unknown error');
    await expect(createProvider().getToken()).rejects.toThrow('Unknown error');
  });
});
