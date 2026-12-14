import {
  createApiFactory,
  discoveryApiRef,
  fetchApiRef,
} from "@backstage/core-plugin-api";
import {
  ApiBlueprint,
  createFrontendPlugin,
  createRouteRef,
  PageBlueprint,
  SubPageBlueprint,
} from "@backstage/frontend-plugin-api";
import { SpaceliftApi, spaceliftApiRef } from "./api/SpaceliftApiClient";
import { SpaceliftIcon } from "./components/SpaceliftIcon";

const rootRouteRef = createRouteRef();

/**
 * API extension for the Spacelift API.
 *
 * @alpha
 */
const spaceliftApiExtension = ApiBlueprint.make({
  name: "spacelift-api",
  params: defineParams =>
    defineParams(
      createApiFactory({
        api: spaceliftApiRef,
        deps: {
          discoveryApi: discoveryApiRef,
          fetchApi: fetchApiRef,
        },
        factory: ({ discoveryApi, fetchApi }) =>
          new SpaceliftApi(discoveryApi, fetchApi),
      }),
    ),
});

/**
 * Page extension for the Spacelift Stacks page.
 *
 * @alpha
 */
const spaceliftPageExtension = PageBlueprint.make({
  params: {
    path: "/spacelift",
    title: "Spacelift",
    icon: <SpaceliftIcon />,
    routeRef: rootRouteRef,
    loader: () => import("./components/Stacks").then((m) => <m.StacksPage />),
  },
});

/**
 * Settings sub-page extension for managing the user's Spacelift connection.
 *
 * @alpha
 */
const spaceliftSettingsExtension = SubPageBlueprint.make({
  name: "settings",
  attachTo: { id: "page:user-settings", input: "pages" },
  params: {
    path: "spacelift",
    title: "Spacelift",
    loader: () =>
      import("./components/SpaceliftSettings").then((m) => (
        <m.SpaceliftSettings />
      )),
  },
});

/**
 * Backstage frontend plugin for Spacelift.
 *
 * @alpha
 */
export default createFrontendPlugin({
  pluginId: "spacelift",
  extensions: [
    spaceliftApiExtension,
    spaceliftPageExtension,
    spaceliftSettingsExtension,
  ],
  routes: {
    root: rootRouteRef,
  },
});
