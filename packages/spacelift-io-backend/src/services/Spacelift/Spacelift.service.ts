import { gql, request } from 'graphql-request';
import { SpaceliftService, SpaceliftServiceCtx } from './types';

const UPSTREAM_TIMEOUT_MS = 15_000;

export function createSpaceliftService({ hostUrl }: SpaceliftServiceCtx): SpaceliftService {
  const apiUrl = `https://${hostUrl}/graphql`;

  return {
    logout: async accessToken => {
      const logoutMutation = gql`
        mutation Logout {
          logout {
            id
          }
        }
      `;

      await request<{ logout: { id: string } | null }>({
        url: apiUrl,
        document: logoutMutation,
        requestHeaders: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    },
  };
}
