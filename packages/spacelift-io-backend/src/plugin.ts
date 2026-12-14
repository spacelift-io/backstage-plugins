import {
  coreServices,
  createBackendPlugin,
  resolvePackagePath,
} from '@backstage/backend-plugin-api';
import type express from 'express';
import { createRouter } from './router';
import { createApiKeyTokenProvider } from './services/Spacelift/apiKeyToken';
import { createSpaceliftService } from './services/Spacelift/Spacelift.service';
import { createOAuthRouter } from './services/OAuth/oauthRouter';
import { createOAuthStore } from './services/OAuth/oauthStore';
import { createSpaceliftOAuthService } from './services/OAuth/oauth.service';
import { createTokenCipher } from './services/OAuth/tokenCipher';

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
        const hostUrl = config.getString('spacelift.hostUrl');
        const readOnly = config.getOptionalBoolean('spacelift.readOnly') ?? false;
        const tokenEncryptionKey = config.getOptionalString('spacelift.auth.tokenEncryptionKey');
        const apiKey = config.getOptionalString('spacelift.auth.apiKey');
        const apiSecret = config.getOptionalString('spacelift.auth.apiSecret');
        const hasApiKey = Boolean(apiKey || apiSecret);

        if (tokenEncryptionKey && hasApiKey) {
          throw new Error(
            'Invalid spacelift.auth configuration: configure either tokenEncryptionKey (OAuth) or apiKey + apiSecret, not both.'
          );
        }

        const spaceliftService = createSpaceliftService({ hostUrl, logger });

        let getAccessToken: (req: express.Request) => Promise<string>;
        let onUnauthorized: ((req: express.Request) => Promise<void>) | undefined;

        if (tokenEncryptionKey) {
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
          });

          const appBaseUrl = config.getOptionalString('app.baseUrl');
          const appOrigin = appBaseUrl ? new URL(appBaseUrl).origin : undefined;

          httpRouter.use(
            createOAuthRouter({
              httpAuth,
              oauthService,
              logger,
              appOrigin,
              getViewer: spaceliftService.getViewer,
            })
          );
          httpRouter.addAuthPolicy({
            path: '/oauth/callback',
            allow: 'unauthenticated',
          });

          getAccessToken = async req => {
            const credentials = await httpAuth.credentials(req, { allow: ['user'] });
            return oauthService.getAccessToken(credentials.principal.userEntityRef);
          };
          onUnauthorized = async req => {
            const credentials = await httpAuth.credentials(req, { allow: ['user'] });
            await oauthService.disconnect(credentials.principal.userEntityRef);
          };
        } else if (apiKey && apiSecret) {
          const apiKeyTokenProvider = createApiKeyTokenProvider({
            hostUrl,
            apiKey,
            apiSecret,
            logger,
          });
          getAccessToken = () => apiKeyTokenProvider.getToken();
        } else {
          throw new Error(
            'Invalid spacelift.auth configuration: provide tokenEncryptionKey for OAuth, or both apiKey and apiSecret for API key mode.'
          );
        }

        httpRouter.use(
          await createRouter({
            spaceliftService,
            logger,
            readOnly,
            getAccessToken,
            onUnauthorized,
          }),
        );
        httpRouter.addAuthPolicy({
          path: '/health',
          allow: 'unauthenticated',
        });
      },
    });
  },
});
