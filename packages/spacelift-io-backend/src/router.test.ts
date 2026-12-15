import { LoggerService } from '@backstage/backend-plugin-api';
import { mockServices } from '@backstage/backend-test-utils';
import express from 'express';
import request from 'supertest';
import { SpaceliftNotConnectedError } from './helpers/errors';
import { createRouter } from './router';

const mockLogger = mockServices.logger.mock() as jest.Mocked<LoggerService>;
const mockGetAccessToken = jest.fn();
const mockFetch = jest.fn();
const hostUrl = 'test.spacelift.io';
const graphqlEndpoint = `https://${hostUrl}/graphql`;
const userAccessToken = 'user-access-token';

const jsonResponse = (body: unknown, status = 200, contentType = 'application/json') =>
  ({
    status,
    headers: new Headers(contentType ? { 'content-type': contentType } : {}),
    text: async () => JSON.stringify(body),
  }) as unknown as Response;

describe('createRouter', () => {
  let app: express.Express;
  let readOnlyApp: express.Express;

  beforeAll(async () => {
    const router = await createRouter({
      hostUrl,
      logger: mockLogger,
      getAccessToken: mockGetAccessToken,
      readOnly: false,
      fetchImpl: mockFetch,
    });
    app = express().use(router);

    const readOnlyRouter = await createRouter({
      hostUrl,
      logger: mockLogger,
      getAccessToken: mockGetAccessToken,
      readOnly: true,
      fetchImpl: mockFetch,
    });
    readOnlyApp = express().use(readOnlyRouter);
  });

  beforeEach(() => {
    jest.resetAllMocks();
    mockGetAccessToken.mockResolvedValue(userAccessToken);
  });

  describe('GET /health', () => {
    it('should return 200 with status ok', async () => {
      const response = await request(app).get('/health');
      expect(response.status).toEqual(200);
      expect(response.body).toEqual({ status: 'ok' });
      expect(mockLogger.info).toHaveBeenCalledWith('PONG!');
    });
  });

  describe('POST /graphql', () => {
    it('should forward query, variables, and operationName to Spacelift with the user access token', async () => {
      const upstreamBody = { data: { stacks: [{ id: 'stack-1' }] } };
      mockFetch.mockResolvedValueOnce(jsonResponse(upstreamBody));

      const response = await request(app)
        .post('/graphql')
        .send({
          query: 'query GetStacks($id: ID) { stacks { id } }',
          variables: { id: 'stack-1' },
          operationName: 'GetStacks',
        });

      expect(response.status).toEqual(200);
      expect(response.body).toEqual(upstreamBody);
      expect(mockFetch).toHaveBeenCalledWith(graphqlEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userAccessToken}`,
        },
        body: JSON.stringify({
          query: 'query GetStacks($id: ID) { stacks { id } }',
          variables: { id: 'stack-1' },
          operationName: 'GetStacks',
        }),
      });
    });

    it('should omit undefined variables and operationName when forwarding', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ data: { stacks: [] } }, 200, ''));

      const response = await request(app)
        .post('/graphql')
        .send({ query: '{ stacks { id } }' });

      expect(response.status).toEqual(200);
      expect(response.body).toEqual({ data: { stacks: [] } });
      expect(mockFetch).toHaveBeenCalledWith(graphqlEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userAccessToken}`,
        },
        body: JSON.stringify({ query: '{ stacks { id } }' }),
      });
    });

    it('should return 400 when query is missing or blank', async () => {
      const missing = await request(app).post('/graphql').send({});
      expect(missing.status).toEqual(400);
      expect(missing.body).toEqual({ error: 'Missing GraphQL query' });

      const blank = await request(app).post('/graphql').send({ query: '   ' });
      expect(blank.status).toEqual(400);
      expect(blank.body).toEqual({ error: 'Missing GraphQL query' });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should return 401 with SPACELIFT_NOT_CONNECTED when the user has no connection', async () => {
      mockGetAccessToken.mockRejectedValueOnce(new SpaceliftNotConnectedError());

      const response = await request(app)
        .post('/graphql')
        .send({ query: '{ stacks { id } }' });

      expect(response.status).toEqual(401);
      expect(response.body).toEqual({
        error: 'Connect your Spacelift account to continue',
        code: 'SPACELIFT_NOT_CONNECTED',
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should disconnect and return SPACELIFT_NOT_CONNECTED when Spacelift returns HTTP 401', async () => {
      const mockOnUnauthorized = jest.fn().mockResolvedValue(undefined);
      const oauthRouter = await createRouter({
        hostUrl,
        logger: mockLogger,
        getAccessToken: mockGetAccessToken,
        onUnauthorized: mockOnUnauthorized,
        readOnly: false,
        fetchImpl: mockFetch,
      });
      const oauthApp = express().use(oauthRouter);

      mockFetch.mockResolvedValueOnce(jsonResponse({ errors: [{ message: 'Invalid token' }] }, 401));

      const response = await request(oauthApp)
        .post('/graphql')
        .send({ query: '{ stacks { id } }' });

      expect(mockOnUnauthorized).toHaveBeenCalledTimes(1);
      expect(response.status).toEqual(401);
      expect(response.body).toEqual({
        error: 'Connect your Spacelift account to continue',
        code: 'SPACELIFT_NOT_CONNECTED',
      });
    });

    it('should pass through GraphQL errors and upstream status codes', async () => {
      const gqlErrorBody = {
        data: null,
        errors: [{ message: 'unauthorized: missing RUN_TRIGGER' }],
      };
      mockFetch.mockResolvedValueOnce(jsonResponse(gqlErrorBody, 200));

      const response = await request(app)
        .post('/graphql')
        .send({ query: 'mutation { runTrigger(stack: "s1") { id } }' });

      expect(response.status).toEqual(200);
      expect(response.body).toEqual(gqlErrorBody);
    });

    it('should return 500 when fetch throws an unexpected error', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network failure'));

      const response = await request(app)
        .post('/graphql')
        .send({ query: '{ stacks { id } }' });

      expect(response.status).toEqual(500);
      expect(response.body).toEqual({ error: 'An unexpected internal error occurred' });
      expect(mockLogger.error).toHaveBeenCalledWith(
        'Error forwarding GraphQL request:',
        expect.any(Error)
      );
    });

    it('should surface custom errors with status and fallback message', async () => {
      mockGetAccessToken.mockRejectedValueOnce({ status: 429 });

      const response = await request(app)
        .post('/graphql')
        .send({ query: '{ stacks { id } }' });

      expect(response.status).toEqual(429);
      expect(response.body).toEqual({ error: 'An internal error occurred' });
    });

    it('should allow queries when readOnly is enabled', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ data: { stacks: [] } }));

      const response = await request(readOnlyApp)
        .post('/graphql')
        .send({ query: 'query GetStacks { stacks { id } }' });

      expect(response.status).toEqual(200);
      expect(response.body).toEqual({ data: { stacks: [] } });
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should return 403 for mutations when readOnly is enabled', async () => {
      const response = await request(readOnlyApp)
        .post('/graphql')
        .send({ query: 'mutation TriggerRun { runTrigger(stack: "s1") { id } }' });

      expect(response.status).toEqual(403);
      expect(response.body).toEqual({
        error: 'Mutations are disabled. Plugin is in read-only mode.',
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should return 400 for malformed GraphQL when readOnly is enabled', async () => {
      const response = await request(readOnlyApp)
        .post('/graphql')
        .send({ query: 'mutation {{{' });

      expect(response.status).toEqual(400);
      expect(response.body).toEqual({ error: 'Invalid GraphQL query' });
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });
});
