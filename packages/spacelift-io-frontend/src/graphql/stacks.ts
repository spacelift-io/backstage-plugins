import { gql } from 'graphql-request';

export const GET_STACKS_QUERY = gql`
  query GetStacks {
    stacks {
      id
      name
      description
      labels
      state
      branch
      canWrite
      spaceDetails {
        id
        name
      }
    }
  }
`;

export const TRIGGER_RUN_MUTATION = gql`
  mutation TriggerRun($stackId: ID!) {
    runTrigger(stack: $stackId) {
      id
      state
    }
  }
`;
