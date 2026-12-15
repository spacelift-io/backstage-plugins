import { gql } from 'graphql-request';

export const GET_VIEWER_QUERY = gql`
  query GetViewer {
    viewer {
      id
      name
      email
      admin
      teams
      identityProvider
      avatarURL
      validUntil
    }
  }
`;
