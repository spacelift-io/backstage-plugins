import { gql, request } from 'graphql-request';
import { SpaceliftService, SpaceliftServiceCtx } from './types';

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

      await request<{ logout: { id: string } | null }>(
        apiUrl,
        logoutMutation,
        {},
        { Authorization: `Bearer ${accessToken}` }
      );
    },
  };
}
