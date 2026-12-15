import { HttpAuthService, LoggerService } from '@backstage/backend-plugin-api';
import { createHash, timingSafeEqual } from 'crypto';
import express from 'express';
import Router from 'express-promise-router';
import { getUserEntityRef } from '../../helpers/auth';
import { SpaceliftOAuthError } from '../../helpers/errors';
import { SpaceliftOAuthService } from './oauth.service';

export const OAUTH_CONNECTED_MESSAGE = 'spacelift-oauth-connected';
export const OAUTH_STATE_COOKIE = 'spacelift_oauth_state';
const OAUTH_STATE_COOKIE_MAX_AGE_SECONDS = 600;

const safeJsonForScript = (value: string): string => JSON.stringify(value).replace(/</g, '\\u003c');

// The callback is opened by the browser after Spacelift redirects, so its page is
// fixed text. Query values are never echoed into HTML.
const buildCallbackPage = (
  message: string,
  options?: { autoClose?: boolean; appOrigin?: string }
): { html: string; csp: string } => {
  const notifyOpener = options?.appOrigin
    ? `if (window.opener) { window.opener.postMessage({ type: ${safeJsonForScript(
        OAUTH_CONNECTED_MESSAGE
      )} }, ${safeJsonForScript(options.appOrigin)}); }`
    : '';
  const scriptContent = options?.autoClose ? `${notifyOpener}window.close();` : '';
  const scriptTag = scriptContent ? `<script>${scriptContent}</script>` : '';

  const cspDirectives = ["default-src 'none'", "frame-ancestors 'none'"];
  if (scriptContent) {
    const hash = createHash('sha256').update(scriptContent, 'utf8').digest('base64');
    cspDirectives.push(`script-src 'sha256-${hash}'`);
  }

  return {
    html: `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Spacelift</title></head>
  <body><p>${message}</p>${scriptTag}</body>
</html>`,
    csp: cspDirectives.join('; '),
  };
};

const queryParam = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

const parseCookie = (cookieHeader: string | undefined, name: string): string | undefined => {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eqIndex + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
};

const statesMatch = (expected: string | undefined, actual: string | undefined): boolean => {
  if (!expected || !actual) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
};

const buildStateCookie = (req: express.Request, value: string, maxAge: number): string => {
  const path = req.baseUrl || '/';
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${OAUTH_STATE_COOKIE}=${encodeURIComponent(value)}`,
    'HttpOnly',
    'SameSite=Lax',
    `Path=${path}`,
    `Max-Age=${maxAge}`,
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  return parts.join('; ');
};

const setCallbackSecurityHeaders = (res: express.Response, csp: string) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', csp);
};

function sendError(res: express.Response, logger: LoggerService, error: unknown, context: string) {
  logger.error(`${context}:`, error as Error);
  const errorLike = error as { status?: unknown; message?: unknown; code?: unknown } | null;
  const status = typeof errorLike?.status === 'number' ? errorLike.status : 500;
  const exposeMessage = error instanceof SpaceliftOAuthError || (status >= 400 && status < 500);
  const message =
    exposeMessage && typeof errorLike?.message === 'string' && errorLike.message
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
}: {
  httpAuth: HttpAuthService;
  oauthService: SpaceliftOAuthService;
  logger: LoggerService;
  appOrigin?: string;
}): express.Router {
  const router = Router();

  router.get('/oauth/status', async (req, res) => {
    try {
      const userEntityRef = await getUserEntityRef(httpAuth, req);
      const connected = await oauthService.isConnected(userEntityRef);
      res.json({ connected });
    } catch (error) {
      sendError(res, logger, error, 'Error checking Spacelift connection');
    }
  });

  router.get('/oauth/start', async (req, res) => {
    try {
      const userEntityRef = await getUserEntityRef(httpAuth, req);
      const authorizationUrl = await oauthService.createAuthorizationUrl(userEntityRef);
      const state = new URL(authorizationUrl).searchParams.get('state');
      if (state) {
        res.setHeader(
          'Set-Cookie',
          buildStateCookie(req, state, OAUTH_STATE_COOKIE_MAX_AGE_SECONDS)
        );
      }
      res.json({ authorizationUrl });
    } catch (error) {
      sendError(res, logger, error, 'Error starting Spacelift connection');
    }
  });

  router.get('/oauth/callback', async (req, res) => {
    res.setHeader('Set-Cookie', buildStateCookie(req, '', 0));

    try {
      const state = queryParam(req.query.state);
      const cookieState = parseCookie(req.headers.cookie, OAUTH_STATE_COOKIE);
      if (!statesMatch(cookieState, state)) {
        throw new SpaceliftOAuthError(
          'OAuth state cookie is missing or does not match. Start the connection again from Backstage.',
          400,
          'invalid_state'
        );
      }

      await oauthService.completeAuthorization({
        state,
        code: queryParam(req.query.code),
        error: queryParam(req.query.error),
      });
      const page = buildCallbackPage(
        'Your Spacelift account is connected. You can close this window.',
        { autoClose: true, appOrigin }
      );
      setCallbackSecurityHeaders(res, page.csp);
      res.type('html').send(page.html);
    } catch (error) {
      logger.error('Error completing Spacelift connection:', error as Error);
      const status = error instanceof SpaceliftOAuthError ? error.status : 500;
      const page = buildCallbackPage(
        'Spacelift could not be connected. Close this window and try again from Backstage.'
      );
      setCallbackSecurityHeaders(res, page.csp);
      res.status(status).type('html').send(page.html);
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
