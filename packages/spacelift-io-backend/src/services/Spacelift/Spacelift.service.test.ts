import { mockServices } from '@backstage/backend-test-utils';
import { request } from 'graphql-request';
import { generateMockStacks, mockStack } from '../../__test__/mocks/stack';
import { createSpaceliftService } from './Spacelift.service';

// Mock graphql-request
jest.mock('graphql-request', () => ({
  request: jest.fn(),
  gql: jest.fn(query => query),
}));

const mockLogger = mockServices.logger.mock();

const hostUrl = 'test.spacelift.io';
const endpoint = `https://${hostUrl}/graphql`;
const accessToken = 'test-access-token';
const authorizationHeader = { Authorization: `Bearer ${accessToken}` };

const checkGqlQuery = (query: string) => {
  return expect.arrayContaining([expect.stringContaining(query)]);
};

describe('createSpaceliftService', () => {
  let service: ReturnType<typeof createSpaceliftService>;

  beforeEach(() => {
    jest.clearAllMocks();
    service = createSpaceliftService({ hostUrl, logger: mockLogger });
  });

  describe('getStacks', () => {
    it('should send the given access token and return validated stacks', async () => {
      const mockStacksData = generateMockStacks(5);
      (request as jest.Mock).mockResolvedValueOnce({ stacks: mockStacksData });

      const stacks = await service.getStacks(accessToken);

      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(
        endpoint,
        checkGqlQuery('query GetStacks'),
        {},
        authorizationHeader
      );
      expect(stacks).toEqual(mockStacksData);
    });

    it('should throw if API returns invalid stack data', async () => {
      (request as jest.Mock).mockResolvedValueOnce({ stacks: [{ id: 'stack1', name: 123 }] });

      await expect(service.getStacks(accessToken)).rejects.toThrow(/Invalid stack:/g);
    });

    it('should throw if API call for stacks fails', async () => {
      (request as jest.Mock).mockRejectedValueOnce(new Error('API error fetching stacks'));

      await expect(service.getStacks(accessToken)).rejects.toThrow(/API error fetching stacks/g);
    });

    it('should return the stacks it validated', async () => {
      (request as jest.Mock).mockResolvedValueOnce({ stacks: [mockStack] });

      await expect(service.getStacks(accessToken)).resolves.toEqual([mockStack]);
    });
  });

  describe('triggerRun', () => {
    const stackId = 'test-stack-id';

    it('should trigger a run with the given access token and validate the result', async () => {
      const mockRunResultData = { id: 'run1', state: 'QUEUED' };
      (request as jest.Mock).mockResolvedValueOnce({ runTrigger: mockRunResultData });

      const result = await service.triggerRun(accessToken, stackId);

      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(
        endpoint,
        checkGqlQuery('mutation TriggerRun'),
        { stackId },
        authorizationHeader
      );
      expect(result).toEqual(mockRunResultData);
    });

    it('should throw if API returns invalid run trigger data', async () => {
      (request as jest.Mock).mockResolvedValueOnce({
        runTrigger: { id: 'run1', state: 123 },
      });

      await expect(service.triggerRun(accessToken, stackId)).rejects.toThrow(
        /Invalid run trigger result:/g
      );
    });

    it('should throw if API call for triggering run fails', async () => {
      (request as jest.Mock).mockRejectedValueOnce(new Error('API error triggering run'));

      await expect(service.triggerRun(accessToken, stackId)).rejects.toThrow(
        'API error triggering run'
      );
    });
  });

  describe('getViewer', () => {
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

    it('should fetch and validate the viewer with the given access token', async () => {
      (request as jest.Mock).mockResolvedValueOnce({ viewer: mockViewer });

      const result = await service.getViewer(accessToken);

      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(
        endpoint,
        checkGqlQuery('query GetViewer'),
        {},
        authorizationHeader
      );
      expect(result).toEqual(mockViewer);
    });

    it('should return null when viewer is null', async () => {
      (request as jest.Mock).mockResolvedValueOnce({ viewer: null });

      await expect(service.getViewer(accessToken)).resolves.toBeNull();
    });

    it('should throw if API returns invalid viewer data', async () => {
      (request as jest.Mock).mockResolvedValueOnce({ viewer: { id: 123 } });

      await expect(service.getViewer(accessToken)).rejects.toThrow(/Invalid viewer:/);
    });
  });

  describe('logout', () => {
    it('should call the logout mutation with the given access token', async () => {
      (request as jest.Mock).mockResolvedValueOnce({ logout: { id: 'sess-1' } });

      await service.logout(accessToken);

      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(
        endpoint,
        checkGqlQuery('mutation Logout'),
        {},
        authorizationHeader
      );
    });
  });
});
