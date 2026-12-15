import { mockServices } from '@backstage/backend-test-utils';
import { request } from 'graphql-request';
import { createSpaceliftService } from './Spacelift.service';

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
