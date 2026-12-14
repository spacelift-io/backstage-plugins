import { LoggerService } from '@backstage/backend-plugin-api';
import { Stack, TriggerRunResponse } from '../../types';

export type SpaceliftServiceCtx = {
  hostUrl: string;
  logger: LoggerService;
};

export type SpaceliftViewer = {
  id: string;
  name: string;
  email: string;
  admin: boolean;
  teams: string[];
  identityProvider: string;
  avatarURL: string;
  validUntil: number;
};

/**
 * Every call takes the access token to act with. In API key mode that is the
 * token minted from the shared key; in OAuth mode it is the calling user's token.
 */
export type SpaceliftService = {
  getStacks: (accessToken: string) => Promise<Stack[]>;
  triggerRun: (accessToken: string, stackId: string) => Promise<TriggerRunResponse>;
  getViewer: (accessToken: string) => Promise<SpaceliftViewer | null>;
};
