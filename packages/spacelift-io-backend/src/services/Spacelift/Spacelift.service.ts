import { gql, request } from "graphql-request";
import {
  validateStacks,
  validateTriggerRunResult,
} from "../../helpers/validations";
import { SpaceliftService, SpaceliftServiceCtx, SpaceliftViewer } from "./types";

export function createSpaceliftService({
  hostUrl,
  logger,
}: SpaceliftServiceCtx): SpaceliftService {
  const apiUrl = `https://${hostUrl}/graphql`;

  return {
    getStacks: async (accessToken) => {
      const stacksQuery = gql`
        query GetStacks {
          stacks {
            id
            name
            description
            labels
            state
            branch
            spaceDetails {
              id
              name
            }
          }
        }
      `;

      logger.info("Fetching stacks");
      const rawResponse = await request<{ stacks: unknown[] }>(
        apiUrl,
        stacksQuery,
        {},
        { Authorization: `Bearer ${accessToken}` },
      );

      const validationResult = validateStacks(rawResponse.stacks);

      logger.info("Stacks fetched and validated successfully 🎉");
      return validationResult;
    },
    triggerRun: async (accessToken, stackId) => {
      const triggerRunMutation = gql`
        mutation TriggerRun($stackId: ID!) {
          runTrigger(stack: $stackId) {
            id
            state
          }
        }
      `;

      logger.info(`Triggering run for stack ${stackId}`);
      const rawResponse = await request<{ runTrigger: unknown }>(
        apiUrl,
        triggerRunMutation,
        { stackId },
        { Authorization: `Bearer ${accessToken}` },
      );

      const validationResult = validateTriggerRunResult(rawResponse.runTrigger);

      logger.info(
        `Run triggered and validated successfully for stack ${stackId} 🎉`,
      );
      return validationResult;
    },
    getViewer: async (accessToken) => {
      const viewerQuery = gql`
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

      const rawResponse = await request<{ viewer: SpaceliftViewer | null }>(
        apiUrl,
        viewerQuery,
        {},
        { Authorization: `Bearer ${accessToken}` },
      );

      return rawResponse.viewer ?? null;
    },
  };
}
