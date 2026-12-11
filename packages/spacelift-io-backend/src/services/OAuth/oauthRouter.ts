import { HttpAuthService, LoggerService } from '@backstage/backend-plugin-api';
import express from 'express';
import Router from 'express-promise-router';
import { SpaceliftOAuthError } from '../../helpers/errors';
import { SpaceliftOAuthService } from './oauth.service';

// The callback is opened by the browser after Spacelift redirects, so its page is
// fixed text. Query values are never echoed into HTML.
const callbackPage = (message: string) => `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Spacelift</title></head>
  <body><p>${message}</p></body>
</html>`;

const queryParam = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

function sendError(res: express.Response, logger: LoggerService, error: any, context: string) {
  logger.error(`${context}:`, error as Error);
  const status = typeof error?.status === 'number' ? error.status : 500;
  res.status(status).json({
    error: error?.message || 'An unexpected internal error occurred',
    ...(error?.code ? { code: error.code } : {}),
  });
}

export function createOAuthRouter({
  httpAuth,
  oauthService,
  logger,
}: {
  httpAuth: HttpAuthService;
  oauthService: SpaceliftOAuthService;
  logger: LoggerService;
}): express.Router {
  const router = Router();

  router.get('/oauth/status', async (req, res) => {
    try {
      const credentials = await httpAuth.credentials(req, { allow: ['user'] });
      const connected = await oauthService.isConnected(credentials.principal.userEntityRef);
      res.json({ connected });
    } catch (error) {
      sendError(res, logger, error, 'Error checking Spacelift connection');
    }
  });

  router.get('/oauth/start', async (req, res) => {
    try {
      const credentials = await httpAuth.credentials(req, { allow: ['user'] });
      const authorizationUrl = await oauthService.createAuthorizationUrl(
        credentials.principal.userEntityRef
      );
      res.json({ authorizationUrl });
    } catch (error) {
      sendError(res, logger, error, 'Error starting Spacelift connection');
    }
  });

  router.get('/oauth/callback', async (req, res) => {
    try {
      await oauthService.completeAuthorization({
        state: queryParam(req.query.state),
        code: queryParam(req.query.code),
        error: queryParam(req.query.error),
      });
      res
        .type('html')
        .send(callbackPage('Your Spacelift account is connected. You can close this window.'));
    } catch (error) {
      logger.error('Error completing Spacelift connection:', error as Error);
      const status = error instanceof SpaceliftOAuthError ? error.status : 500;
      res
        .status(status)
        .type('html')
        .send(
          callbackPage(
            'Spacelift could not be connected. Close this window and try again from Backstage.'
          )
        );
    }
  });

  router.post('/oauth/logout', async (req, res) => {
    try {
      const credentials = await httpAuth.credentials(req, { allow: ['user'] });
      await oauthService.disconnect(credentials.principal.userEntityRef);
      res.status(204).end();
    } catch (error) {
      sendError(res, logger, error, 'Error disconnecting Spacelift account');
    }
  });

  return router;
}
