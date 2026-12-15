import { LoggerService } from '@backstage/backend-plugin-api';
import express from 'express';
import Router from 'express-promise-router';
import { Kind, parse } from 'graphql';
import { SpaceliftNotConnectedError } from './helpers/errors';

const UPSTREAM_TIMEOUT_MS = 15_000;

function sendError(res: express.Response, logger: LoggerService, error: unknown, context: string) {
  logger.error(`${context}:`, error as Error);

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

function hasNonQueryOperation(query: string): boolean {
  const document = parse(query, { maxTokens: 1000 });
  return document.definitions.some(
    definition =>
      definition.kind === Kind.OPERATION_DEFINITION && definition.operation !== 'query'
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isJsonContentType(contentType: string): boolean {
  const mediaType = contentType.split(';')[0].trim().toLowerCase();
  return mediaType === 'application/json' || mediaType === 'application/graphql-response+json';
}

export async function createRouter({
  hostUrl,
  logger,
  readOnly,
  getAccessToken,
  onUnauthorized,
  fetchImpl = fetch,
}: {
  hostUrl: string;
  logger: LoggerService;
  readOnly: boolean;
  getAccessToken: (req: express.Request) => Promise<string>;
  onUnauthorized?: (req: express.Request) => Promise<void>;
  fetchImpl?: typeof fetch;
}): Promise<express.Router> {
  const router = Router();
  router.use(express.json({ limit: '100kb' }));

  const graphqlUrl = `https://${hostUrl}/graphql`;

  router.get('/health', (_, res) => {
    logger.info('PONG!');
    res.json({ status: 'ok' });
  });

  router.post('/graphql', async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const query = typeof req.body?.query === 'string' ? req.body.query : '';
    if (!query.trim()) {
      res.status(400).json({ error: 'Missing GraphQL query' });
      return;
    }

    if (req.body.variables !== undefined && !isPlainObject(req.body.variables)) {
      res.status(400).json({ error: 'GraphQL variables must be a JSON object' });
      return;
    }

    if (req.body.operationName !== undefined && typeof req.body.operationName !== 'string') {
      res.status(400).json({ error: 'GraphQL operationName must be a string' });
      return;
    }

    if (readOnly) {
      let nonQuery: boolean;
      try {
        nonQuery = hasNonQueryOperation(query);
      } catch {
        res.status(400).json({ error: 'Invalid GraphQL query' });
        return;
      }

      if (nonQuery) {
        res.status(403).json({
          error: 'Mutations are disabled. Plugin is in read-only mode.',
        });
        return;
      }
    }

    try {
      const accessToken = await getAccessToken(req);
      const payload: Record<string, unknown> = { query };
      if (req.body.variables !== undefined) {
        payload.variables = req.body.variables;
      }
      if (req.body.operationName !== undefined) {
        payload.operationName = req.body.operationName;
      }

      const upstream = await fetchImpl(graphqlUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });

      if (upstream.status === 401 && onUnauthorized) {
        await onUnauthorized(req);
        const notConnected = new SpaceliftNotConnectedError();
        res.status(notConnected.status).json({
          error: notConnected.message,
          code: notConnected.code,
        });
        return;
      }

      const contentType = upstream.headers.get('content-type') || '';
      if (!isJsonContentType(contentType)) {
        logger.warn(`Unexpected upstream content-type "${contentType}" from Spacelift GraphQL`);
        res.status(502).json({ error: 'Unexpected response from Spacelift' });
        return;
      }

      const body = await upstream.text();
      res.status(upstream.status).type('application/json').send(body);
    } catch (error) {
      sendError(res, logger, error, 'Error forwarding GraphQL request');
    }
  });

  return router;
}
