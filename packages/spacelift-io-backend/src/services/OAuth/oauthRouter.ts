import { HttpAuthService, LoggerService } from '@backstage/backend-plugin-api';
import express from 'express';
import Router from 'express-promise-router';
import { getUserEntityRef } from '../../helpers/auth';
import { SpaceliftNotConnectedError, SpaceliftOAuthError } from '../../helpers/errors';
import { SpaceliftViewer } from '../Spacelift/types';
import { SpaceliftOAuthService } from './oauth.service';

export const OAUTH_CONNECTED_MESSAGE = 'spacelift-oauth-connected';

// The callback is opened by the browser after Spacelift redirects, so its page is
// fixed text. Query values are never echoed into HTML.
const callbackPage = (
  message: string,
  options?: { autoClose?: boolean; appOrigin?: string }
) => {
  const notifyOpener = options?.appOrigin
    ? `if (window.opener) { window.opener.postMessage({ type: ${JSON.stringify(
        OAUTH_CONNECTED_MESSAGE
      )} }, ${JSON.stringify(options.appOrigin)}); }`
    : '';
  const script = options?.autoClose
    ? `<script>${notifyOpener}window.close();</script>`
    : '';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Spacelift</title></head>
  <body><p>${message}</p>${script}</body>
</html>`;
};

const queryParam = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

function sendError(res: express.Response, logger: LoggerService, error: unknown, context: string) {
  logger.error(`${context}:`, error as Error);
  const errorLike = error as { status?: unknown; message?: unknown; code?: unknown } | null;
  const status = typeof errorLike?.status === 'number' ? errorLike.status : 500;
  const message =
    typeof errorLike?.message === 'string' && errorLike.message
      ? errorLike.message
      : 'An unexpected internal error occurred';
  const code = typeof errorLike?.code === 'string' ? errorLike.code : undefined;

  res.status(status).json({
    error: message,
    ...(code ? { code } : {}),
  });
}

export function createOAuthRouter({
  httpAuth,
  oauthService,
  logger,
  appOrigin,
  getViewer,
}: {
  httpAuth: HttpAuthService;
  oauthService: SpaceliftOAuthService;
  logger: LoggerService;
  appOrigin?: string;
  getViewer?: (accessToken: string) => Promise<SpaceliftViewer | null>;
}): express.Router {
  const router = Router();

  router.get('/oauth/status', async (req, res) => {
    try {
      const userEntityRef = await getUserEntityRef(httpAuth, req);

      if (!getViewer) {
        const connected = await oauthService.isConnected(userEntityRef);
        res.json({ connected, viewer: null });
        return;
      }

      try {
        const accessToken = await oauthService.getAccessToken(userEntityRef);
        const viewer = await getViewer(accessToken);
        res.json({ connected: true, viewer });
      } catch (error) {
        if (error instanceof SpaceliftNotConnectedError) {
          res.json({ connected: false, viewer: null });
          return;
        }
        const message = error instanceof Error ? error.message : String(error);
        logger.warn(`Failed to load Spacelift viewer for ${userEntityRef}: ${message}`);
        res.json({ connected: true, viewer: null });
      }
    } catch (error) {
      sendError(res, logger, error, 'Error checking Spacelift connection');
    }
  });

  router.get('/oauth/start', async (req, res) => {
    try {
      const userEntityRef = await getUserEntityRef(httpAuth, req);
      const authorizationUrl = await oauthService.createAuthorizationUrl(userEntityRef);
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
      res.type('html').send(
        callbackPage('Your Spacelift account is connected. You can close this window.', {
          autoClose: true,
          appOrigin,
        })
      );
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
      const userEntityRef = await getUserEntityRef(httpAuth, req);
      await oauthService.disconnect(userEntityRef);
      res.status(204).end();
    } catch (error) {
      sendError(res, logger, error, 'Error disconnecting Spacelift account');
    }
  });

  return router;
}
