import { LoggerService } from '@backstage/backend-plugin-api';
import express from 'express';
import Router from 'express-promise-router';
import { ClientError } from 'graphql-request';
import { SpaceliftNotConnectedError } from './helpers/errors';
import { SpaceliftService } from './services/Spacelift/types';

function graphqlErrorStatus(error: ClientError, message: string): number {
  const responseStatus = error.response.status;
  if (responseStatus && responseStatus >= 400) {
    return responseStatus;
  }

  if (message.toLowerCase().startsWith('unauthorized')) {
    return 403;
  }

  return 500;
}

// Helper to map service errors to HTTP responses
async function handleError(
  req: express.Request,
  res: express.Response,
  logger: LoggerService,
  error: unknown,
  context: string,
  onUnauthorized?: (req: express.Request) => Promise<void>
) {
  logger.error(`${context}:`, error as Error);

  if (error instanceof ClientError) {
    if (error.response.status === 401 && onUnauthorized) {
      await onUnauthorized(req);
      const notConnected = new SpaceliftNotConnectedError();
      res.status(notConnected.status).json({
        error: notConnected.message,
        code: notConnected.code,
      });
      return;
    }

    const gqlError = error.response.errors?.[0];
    const message = gqlError?.message || 'GraphQL request failed';
    const statusCode = graphqlErrorStatus(error, message);

    res.status(statusCode).json({ error: message, details: gqlError?.extensions });
    return;
  }

  // Other errors (e.g., network issues, unexpected errors in service)
  const errorLike = error as { status?: unknown; message?: unknown; code?: unknown } | null;
  if (typeof errorLike?.status === 'number') {
    res.status(errorLike.status).json({
      error:
        typeof errorLike.message === 'string' && errorLike.message
          ? errorLike.message
          : 'An internal error occurred',
      ...(typeof errorLike.code === 'string' ? { code: errorLike.code } : {}),
    });
  } else {
    res.status(500).json({ error: 'An unexpected internal error occurred' });
  }
}

export async function createRouter({
  spaceliftService,
  logger,
  readOnly,
  getAccessToken,
  onUnauthorized,
}: {
  spaceliftService: SpaceliftService;
  logger: LoggerService;
  readOnly: boolean;
  getAccessToken: (req: express.Request) => Promise<string>;
  onUnauthorized?: (req: express.Request) => Promise<void>;
}): Promise<express.Router> {
  const router = Router();
  router.use(express.json());

  router.get('/health', (_, res) => {
    logger.info('PONG!');
    res.json({ status: 'ok' });
  });

  router.get('/stacks', async (req, res) => {
    try {
      const accessToken = await getAccessToken(req);
      const stacks = await spaceliftService.getStacks(accessToken);
      res.json(stacks);
    } catch (error) {
      await handleError(req, res, logger, error, 'Error fetching stacks', onUnauthorized);
    }
  });

  router.post('/stacks/:stackId/trigger', async (req, res) => {
    if (readOnly) {
      res.status(403).json({
        error: 'Trigger functionality is disabled. Plugin is in read-only mode.',
      });
      return;
    }

    const { stackId } = req.params;
    try {
      const accessToken = await getAccessToken(req);
      const runTrigger = await spaceliftService.triggerRun(accessToken, stackId);
      res.json(runTrigger);
    } catch (error) {
      await handleError(
        req,
        res,
        logger,
        error,
        `Error triggering run for stack ${stackId}`,
        onUnauthorized
      );
    }
  });

  return router;
}
