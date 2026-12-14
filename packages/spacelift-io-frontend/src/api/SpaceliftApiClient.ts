import { createApiRef, DiscoveryApi, FetchApi } from '@backstage/core-plugin-api';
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
  enabled: boolean;
  connected: boolean;
  viewer?: SpaceliftViewer | null;
};

export interface ISpaceliftApi {
  getStacks(): Promise<Stack[]>;
  triggerRun(stackId: string): Promise<TriggerRunResponse>;
  getOAuthStatus(): Promise<OAuthStatus>;
  startOAuth(): Promise<{ authorizationUrl: string }>;
  disconnectOAuth(): Promise<void>;
}

export const spaceliftApiRef = createApiRef<ISpaceliftApi>({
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

export class SpaceliftApi implements ISpaceliftApi {
  constructor(private discoveryApi: DiscoveryApi, private fetchApi: FetchApi) {}

  async getStacks(): Promise<Stack[]> {
    const url = await this.discoveryApi.getBaseUrl('spacelift-io');

    const response = await this.fetchApi.fetch(`${url}/stacks`);
    if (!response.ok) {
      await throwResponseError(response);
    }
    return response.json();
  }

  async triggerRun(stackId: string): Promise<TriggerRunResponse> {
    const url = await this.discoveryApi.getBaseUrl('spacelift-io');

    const response = await this.fetchApi.fetch(`${url}/stacks/${stackId}/trigger`, {
      method: 'POST',
    });
    if (!response.ok) {
      await throwResponseError(response);
    }
    return response.json();
  }

  async getOAuthStatus(): Promise<OAuthStatus> {
    const url = await this.discoveryApi.getBaseUrl('spacelift-io');

    const response = await this.fetchApi.fetch(`${url}/oauth/status`);
    if (response.status === 404) {
      return { enabled: false, connected: false };
    }
    if (!response.ok) {
      await throwResponseError(response);
    }
    const { connected, viewer } = await response.json();
    return { enabled: true, connected: Boolean(connected), viewer: viewer ?? null };
  }

  async startOAuth(): Promise<{ authorizationUrl: string }> {
    const url = await this.discoveryApi.getBaseUrl('spacelift-io');

    const response = await this.fetchApi.fetch(`${url}/oauth/start`);
    if (!response.ok) {
      await throwResponseError(response);
    }
    return response.json();
  }

  async disconnectOAuth(): Promise<void> {
    const url = await this.discoveryApi.getBaseUrl('spacelift-io');

    const response = await this.fetchApi.fetch(`${url}/oauth/logout`, {
      method: 'POST',
    });
    if (!response.ok) {
      await throwResponseError(response);
    }
  }
}
