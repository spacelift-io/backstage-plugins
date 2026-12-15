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

describe('createSpaceliftService', () => {
  let service: ReturnType<typeof createSpaceliftService>;

  beforeEach(() => {
    jest.clearAllMocks();
    service = createSpaceliftService({ hostUrl, logger: mockLogger });
  });

  describe('logout', () => {
    it('should call the logout mutation with the given access token and timeout signal', async () => {
      (request as jest.Mock).mockResolvedValueOnce({ logout: { id: 'sess-1' } });

      await service.logout(accessToken);

      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(
        expect.objectContaining({
          url: endpoint,
          document: expect.arrayContaining([expect.stringContaining('mutation Logout')]),
          requestHeaders: { Authorization: `Bearer ${accessToken}` },
          signal: expect.any(AbortSignal),
        })
      );
    });
  });
});
