import { LoggerService } from '@backstage/backend-plugin-api';
import { mockServices } from '@backstage/backend-test-utils';
import express from 'express';
import { ClientError, GraphQLResponse } from 'graphql-request'; // Keep this import
import request from 'supertest';
import { generateMockStacks } from './__test__/mocks/stack';
import { createRouter } from './router';
import { SpaceliftNotConnectedError } from './helpers/errors';
import { SpaceliftService } from './services/Spacelift/types';

// Mock SpaceliftService
const mockSpaceliftService = {
  getStacks: jest.fn(),
  triggerRun: jest.fn(),
  getViewer: jest.fn(),
  logout: jest.fn(),
} as jest.Mocked<SpaceliftService>;

const mockLogger = mockServices.logger.mock() as jest.Mocked<LoggerService>; // Added type assertion
const mockGetAccessToken = jest.fn();
const userAccessToken = 'user-access-token';

describe('createRouter', () => {
  let app: express.Express;
  let readOnlyApp: express.Express;

  beforeAll(async () => {
    const router = await createRouter({
      logger: mockLogger,
      spaceliftService: mockSpaceliftService,
      getAccessToken: mockGetAccessToken,
      readOnly: false,
    });
    app = express().use(router);

    const readOnlyRouter = await createRouter({
      logger: mockLogger,
      spaceliftService: mockSpaceliftService,
      getAccessToken: mockGetAccessToken,
      readOnly: true,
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

  describe('GET /stacks', () => {
    it('should return 200 and stacks on success', async () => {
      const mockStacks = generateMockStacks(1);
      mockSpaceliftService.getStacks.mockResolvedValueOnce(mockStacks);

      const response = await request(app).get('/stacks');

      expect(response.status).toEqual(200);
      expect(response.body).toEqual(mockStacks);
      expect(mockSpaceliftService.getStacks).toHaveBeenCalledWith(userAccessToken);
    });

    it('should return 401 with SPACELIFT_NOT_CONNECTED when the user has no connection', async () => {
      mockGetAccessToken.mockRejectedValueOnce(new SpaceliftNotConnectedError());

      const response = await request(app).get('/stacks');

      expect(response.status).toEqual(401);
      expect(response.body).toEqual({
        error: 'Connect your Spacelift account to continue',
        code: 'SPACELIFT_NOT_CONNECTED',
      });
      expect(mockSpaceliftService.getStacks).not.toHaveBeenCalled();
    });

    it('should disconnect and return SPACELIFT_NOT_CONNECTED when Spacelift returns HTTP 401', async () => {
      const mockOnUnauthorized = jest.fn().mockResolvedValue(undefined);
      const oauthRouter = await createRouter({
        logger: mockLogger,
        spaceliftService: mockSpaceliftService,
        getAccessToken: mockGetAccessToken,
        onUnauthorized: mockOnUnauthorized,
        readOnly: false,
      });
      const oauthApp = express().use(oauthRouter);

      const mockErrorResponse = {
        errors: [{ message: 'Invalid token' }],
        status: 401,
        data: null,
      } as unknown as GraphQLResponse;
      mockSpaceliftService.getStacks.mockRejectedValueOnce(
        new ClientError(mockErrorResponse, { query: '' })
      );

      const response = await request(oauthApp).get('/stacks');

      expect(mockOnUnauthorized).toHaveBeenCalledTimes(1);
      expect(response.status).toEqual(401);
      expect(response.body).toEqual({
        error: 'Connect your Spacelift account to continue',
        code: 'SPACELIFT_NOT_CONNECTED',
      });
    });

    it('should return 500 if service throws an error', async () => {
      mockSpaceliftService.getStacks.mockRejectedValueOnce(new Error('Service Error'));

      const response = await request(app).get('/stacks');

      expect(response.status).toEqual(500);
      expect(response.body).toEqual({ error: 'An unexpected internal error occurred' });
      expect(mockLogger.error).toHaveBeenCalledWith('Error fetching stacks:', expect.any(Error));
    });

    it('should handle ClientError from service correctly', async () => {
      const mockErrorResponse = {
        errors: [
          {
            message: 'GraphQL Error Message',
            extensions: { code: 'SOME_ERROR_CODE' },
          },
        ],
        status: 403,
        data: {},
      } as unknown as GraphQLResponse;

      const clientError = new ClientError(mockErrorResponse, { query: '' });
      mockSpaceliftService.getStacks.mockRejectedValueOnce(clientError);

      const response = await request(app).get('/stacks');

      expect(response.status).toEqual(403);
      expect(response.body).toEqual({
        error: 'GraphQL Error Message',
        details: { code: 'SOME_ERROR_CODE' },
      });
      expect(mockLogger.error).toHaveBeenCalledWith(
        'Error fetching stacks:',
        expect.any(ClientError)
      );
    });

    it('should handle error with status and message from service correctly', async () => {
      const customError = {
        status: 418,
        message: "I'm a teapot",
      };
      mockSpaceliftService.getStacks.mockRejectedValueOnce(customError);

      const response = await request(app).get('/stacks');

      expect(response.status).toEqual(418);
      expect(response.body).toEqual({ error: "I'm a teapot" });
      expect(mockLogger.error).toHaveBeenCalledWith('Error fetching stacks:', customError);
    });
  });

  describe('POST /stacks/:stackId/trigger', () => {
    const stackId = 'test-stack-id';

    it('should return 200 and trigger result on success', async () => {
      const mockTriggerResult = { id: 'run1', state: 'QUEUED' };
      mockSpaceliftService.triggerRun.mockResolvedValueOnce(mockTriggerResult);

      const response = await request(app).post(`/stacks/${stackId}/trigger`);

      expect(response.status).toEqual(200);
      expect(response.body).toEqual(mockTriggerResult);
      expect(mockSpaceliftService.triggerRun).toHaveBeenCalledWith(userAccessToken, stackId);
    });

    it('should return 500 if service throws an error', async () => {
      mockSpaceliftService.triggerRun.mockRejectedValueOnce(new Error('Service Trigger Error'));

      const response = await request(app).post(`/stacks/${stackId}/trigger`);

      expect(response.status).toEqual(500);
      expect(response.body).toEqual({ error: 'An unexpected internal error occurred' });
      expect(mockLogger.error).toHaveBeenCalledWith(
        `Error triggering run for stack ${stackId}:`,
        expect.any(Error)
      );
    });

    it('should handle ClientError from service correctly on trigger', async () => {
      const stackId = 'test-stack-id';
      const mockErrorResponse = {
        data: {},
      } as unknown as GraphQLResponse;
      const clientError = new ClientError(mockErrorResponse, { query: '' });
      mockSpaceliftService.triggerRun.mockRejectedValueOnce(clientError);

      const response = await request(app).post(`/stacks/${stackId}/trigger`);

      expect(response.status).toEqual(500);
      expect(response.body).toEqual({
        error: 'GraphQL request failed',
        details: undefined,
      });
      expect(mockLogger.error).toHaveBeenCalledWith(
        `Error triggering run for stack ${stackId}:`,
        expect.any(ClientError)
      );
    });

    it('should return 403 when GraphQL returns an unauthorized error with HTTP 200', async () => {
      const mockErrorResponse = {
        data: null,
        errors: [
          {
            message:
              "unauthorized: you need 'RUN_TRIGGER' permission or Space admin role to trigger this run",
          },
        ],
        status: 200,
      } as unknown as GraphQLResponse;
      mockSpaceliftService.triggerRun.mockRejectedValueOnce(
        new ClientError(mockErrorResponse, { query: '' })
      );

      const response = await request(app).post(`/stacks/${stackId}/trigger`);

      expect(response.status).toEqual(403);
      expect(response.body).toEqual({
        error:
          "unauthorized: you need 'RUN_TRIGGER' permission or Space admin role to trigger this run",
      });
    });

    it('should return 500 when GraphQL returns a non-auth error with HTTP 200', async () => {
      const mockErrorResponse = {
        data: null,
        errors: [{ message: 'stack is locked' }],
        status: 200,
      } as unknown as GraphQLResponse;
      mockSpaceliftService.triggerRun.mockRejectedValueOnce(
        new ClientError(mockErrorResponse, { query: '' })
      );

      const response = await request(app).post(`/stacks/${stackId}/trigger`);

      expect(response.status).toEqual(500);
      expect(response.body).toEqual({
        error: 'stack is locked',
      });
    });

    it('should handle error with status and message from service correctly on trigger', async () => {
      const stackId = 'test-stack-id';
      const customError = {
        status: 429,
      };
      mockSpaceliftService.triggerRun.mockRejectedValueOnce(customError);

      const response = await request(app).post(`/stacks/${stackId}/trigger`);

      expect(response.status).toEqual(429);
      expect(response.body).toEqual({ error: 'An internal error occurred' });
      expect(mockLogger.error).toHaveBeenCalledWith(
        `Error triggering run for stack ${stackId}:`,
        customError
      );
    });

    it('should disconnect and return SPACELIFT_NOT_CONNECTED on trigger when Spacelift returns HTTP 401', async () => {
      const mockOnUnauthorized = jest.fn().mockResolvedValue(undefined);
      const oauthRouter = await createRouter({
        logger: mockLogger,
        spaceliftService: mockSpaceliftService,
        getAccessToken: mockGetAccessToken,
        onUnauthorized: mockOnUnauthorized,
        readOnly: false,
      });
      const oauthApp = express().use(oauthRouter);

      const mockErrorResponse = {
        errors: [{ message: 'Invalid token' }],
        status: 401,
        data: null,
      } as unknown as GraphQLResponse;
      mockSpaceliftService.triggerRun.mockRejectedValueOnce(
        new ClientError(mockErrorResponse, { query: '' })
      );

      const response = await request(oauthApp).post(`/stacks/${stackId}/trigger`);

      expect(mockOnUnauthorized).toHaveBeenCalledTimes(1);
      expect(response.status).toEqual(401);
      expect(response.body).toEqual({
        error: 'Connect your Spacelift account to continue',
        code: 'SPACELIFT_NOT_CONNECTED',
      });
    });

    it('should return 403 when readOnly is enabled and trigger endpoint is called', async () => {
      const stackId = 'test-stack-id';

      const response = await request(readOnlyApp).post(`/stacks/${stackId}/trigger`);

      expect(response.status).toEqual(403);
      expect(response.body).toEqual({
        error: 'Trigger functionality is disabled. Plugin is in read-only mode.',
      });
      expect(mockSpaceliftService.triggerRun).not.toHaveBeenCalled();
    });
  });
});
