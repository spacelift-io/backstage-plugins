import { createApiRef, DiscoveryApi, FetchApi } from '@backstage/frontend-plugin-api';
import { ClientError, GraphQLClient, Variables } from 'graphql-request';
import { GET_STACKS_QUERY, TRIGGER_RUN_MUTATION } from '../graphql/stacks';
import { GET_VIEWER_QUERY } from '../graphql/viewer';
import { Stack, TriggerRunResponse } from '../types';

export const SPACELIFT_NOT_CONNECTED_CODE = 'SPACELIFT_NOT_CONNECTED';

export class SpaceliftApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message);
    this.name = 'SpaceliftApiError';
  }
}

export const isSpaceliftNotConnectedError = (error: unknown): boolean =>
  error instanceof SpaceliftApiError && error.code === SPACELIFT_NOT_CONNECTED_CODE;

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

export type OAuthStatus = {
  connected: boolean;
};

export interface ISpaceliftApi {
  graphql<TData, TVariables extends Variables = Variables>(
    document: string,
    variables?: TVariables
  ): Promise<TData>;
  getStacks(): Promise<Stack[]>;
  triggerRun(stackId: string): Promise<TriggerRunResponse>;
  getViewer(): Promise<SpaceliftViewer | null>;
  getOAuthStatus(): Promise<OAuthStatus>;
  startOAuth(): Promise<{ authorizationUrl: string }>;
  disconnectOAuth(): Promise<void>;
  getBackendOrigin(): Promise<string>;
}

export const spaceliftApiRef = createApiRef<ISpaceliftApi>().with({
  id: 'plugin.spacelift.io.service',
});

async function throwResponseError(response: Response): Promise<never> {
  const body = await response.json().catch(() => ({}));
  const message =
    typeof body?.error === 'string'
      ? body.error
      : response.statusText || `Request failed with status ${response.status}`;
  const code = typeof body?.code === 'string' ? body.code : undefined;
  throw new SpaceliftApiError(message, response.status, code);
}

function graphqlErrorStatus(message: string): number {
  return message.toLowerCase().startsWith('unauthorized') ? 403 : 500;
}

export class SpaceliftApi implements ISpaceliftApi {
  constructor(private discoveryApi: DiscoveryApi, private fetchApi: FetchApi) {}

  private async fetchFromBackend(path: string, init?: RequestInit): Promise<Response> {
    const url = await this.discoveryApi.getBaseUrl('spacelift-io');
    return init ? this.fetchApi.fetch(`${url}${path}`, init) : this.fetchApi.fetch(`${url}${path}`);
  }

  private async fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await this.fetchFromBackend(path, init);
    if (!response.ok) {
      await throwResponseError(response);
    }
    return response.json();
  }

  async getBackendOrigin(): Promise<string> {
    const url = await this.discoveryApi.getBaseUrl('spacelift-io');
    return new URL(url).origin;
  }

  async graphql<TData, TVariables extends Variables = Variables>(
    document: string,
    variables?: TVariables
  ): Promise<TData> {
    const url = await this.discoveryApi.getBaseUrl('spacelift-io');
    const client = new GraphQLClient(`${url}/graphql`, {
      fetch: async (input, init) => {
        const response = await this.fetchApi.fetch(input, init);
        if (!response.ok) {
          await throwResponseError(response);
        }
        return response;
      },
    });

    try {
      return await client.request<TData>(document, variables);
    } catch (error) {
      if (error instanceof ClientError) {
        const message = error.response.errors?.[0]?.message || 'GraphQL request failed';
        throw new SpaceliftApiError(message, graphqlErrorStatus(message));
      }
      throw error;
    }
  }

  async getStacks(): Promise<Stack[]> {
    const data = await this.graphql<{ stacks: Stack[] }>(GET_STACKS_QUERY);
    return data.stacks;
  }

  async triggerRun(stackId: string): Promise<TriggerRunResponse> {
    const data = await this.graphql<{ runTrigger: TriggerRunResponse }>(TRIGGER_RUN_MUTATION, {
      stackId,
    });
    return data.runTrigger;
  }

  async getViewer(): Promise<SpaceliftViewer | null> {
    const data = await this.graphql<{ viewer: SpaceliftViewer | null }>(GET_VIEWER_QUERY);
    return data.viewer;
  }

  async getOAuthStatus(): Promise<OAuthStatus> {
    const { connected } = await this.fetchJson<{ connected: boolean }>('/oauth/status');
    return { connected: Boolean(connected) };
  }

  startOAuth(): Promise<{ authorizationUrl: string }> {
    return this.fetchJson<{ authorizationUrl: string }>('/oauth/start', {
      credentials: 'include',
    });
  }

  async disconnectOAuth(): Promise<void> {
    const response = await this.fetchFromBackend('/oauth/logout', {
      method: 'POST',
    });
    if (!response.ok) {
      await throwResponseError(response);
    }
  }
}
