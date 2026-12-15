import {
  coreServices,
  createBackendPlugin,
  resolvePackagePath,
} from '@backstage/backend-plugin-api';
import { getUserEntityRef } from './helpers/auth';
import { validateHostUrl } from './helpers/hostUrl';
import { createRouter } from './router';
import { createSpaceliftOAuthService } from './services/OAuth/oauth.service';
import { createOAuthRouter } from './services/OAuth/oauthRouter';
import { createOAuthStore } from './services/OAuth/oauthStore';
import { createTokenCipher } from './services/OAuth/tokenCipher';
import { createSpaceliftService } from './services/Spacelift/Spacelift.service';

/**
 * spaceliftIoPlugin backend plugin
 *
 * @public
 */
export const spaceliftIoPlugin = createBackendPlugin({
  pluginId: 'spacelift-io',
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
        httpAuth: coreServices.httpAuth,
        httpRouter: coreServices.httpRouter,
        config: coreServices.rootConfig,
        database: coreServices.database,
        discovery: coreServices.discovery,
      },
      async init({ logger, httpAuth, httpRouter, config, database, discovery }) {
        const hostUrl = validateHostUrl(config.getString('spacelift.hostUrl'));
        const readOnly = config.getOptionalBoolean('spacelift.readOnly') ?? false;
        const tokenEncryptionKey = config.getString('spacelift.auth.tokenEncryptionKey');

        const spaceliftService = createSpaceliftService({ hostUrl, logger });
        const knex = await database.getClient();
        const store = await createOAuthStore({
          knex,
          migrationsDir: resolvePackagePath(
            '@spacelift-io/backstage-integration-backend',
            'migrations'
          ),
        });
        const oauthService = createSpaceliftOAuthService({
          hostUrl,
          callbackUrl: `${await discovery.getExternalBaseUrl('spacelift-io')}/oauth/callback`,
          store,
          cipher: createTokenCipher(tokenEncryptionKey),
          logger,
          revokeSession: spaceliftService.logout,
        });

        const appBaseUrl = config.getOptionalString('app.baseUrl');
        const appOrigin = appBaseUrl ? new URL(appBaseUrl).origin : undefined;

        httpRouter.use(
          createOAuthRouter({
            httpAuth,
            oauthService,
            logger,
            appOrigin,
          })
        );
        httpRouter.addAuthPolicy({
          path: '/oauth/callback',
          allow: 'unauthenticated',
        });

        httpRouter.use(
          await createRouter({
            hostUrl,
            logger,
            readOnly,
            getAccessToken: async req =>
              oauthService.getAccessToken(await getUserEntityRef(httpAuth, req)),
            onUnauthorized: async req =>
              oauthService.disconnect(await getUserEntityRef(httpAuth, req)),
          })
        );
        httpRouter.addAuthPolicy({
          path: '/health',
          allow: 'unauthenticated',
        });
      },
    });
  },
});
