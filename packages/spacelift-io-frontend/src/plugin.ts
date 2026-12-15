import {
  createApiFactory,
  createPlugin,
  createRoutableExtension,
} from '@backstage/core-plugin-api';
import { coreApis } from '@backstage/frontend-plugin-api';

import { SpaceliftApi, spaceliftApiRef } from './api/SpaceliftApiClient';
import { rootRouteRef } from './routes';

export const spaceliftIoPlugin = createPlugin({
  id: 'spacelift',
  routes: {
    root: rootRouteRef,
  },
  apis: [
    createApiFactory({
      api: spaceliftApiRef,
      deps: {
        discoveryApi: coreApis.discovery,
        fetchApi: coreApis.fetch,
      },
      factory: ({ discoveryApi, fetchApi }) => new SpaceliftApi(discoveryApi, fetchApi),
    }),
  ],
});

export const SpaceliftIoPage = spaceliftIoPlugin.provide(
  createRoutableExtension({
    name: 'SpaceliftIoPage',
    component: () => import('./components/Stacks').then(m => m.StacksPage),
    mountPoint: rootRouteRef,
  })
);
