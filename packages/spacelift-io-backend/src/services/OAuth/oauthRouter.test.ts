import { HttpAuthService, LoggerService } from '@backstage/backend-plugin-api';
import { mockServices } from '@backstage/backend-test-utils';
import express from 'express';
import request from 'supertest';
import { SpaceliftNotConnectedError, SpaceliftOAuthError } from '../../helpers/errors';
import { createOAuthRouter } from './oauthRouter';
import { SpaceliftOAuthService } from './oauth.service';

const userEntityRef = 'user:default/alice';

const mockHttpAuth = {
  credentials: jest.fn(),
} as unknown as jest.Mocked<HttpAuthService>;

const mockOAuthService = {
  createAuthorizationUrl: jest.fn(),
  completeAuthorization: jest.fn(),
  getAccessToken: jest.fn(),
  isConnected: jest.fn(),
  disconnect: jest.fn(),
} as jest.Mocked<SpaceliftOAuthService>;

const mockLogger = mockServices.logger.mock() as jest.Mocked<LoggerService>;

describe('createOAuthRouter', () => {
  let app: express.Express;

  beforeAll(async () => {
    app = express().use(
      createOAuthRouter({
        httpAuth: mockHttpAuth,
        oauthService: mockOAuthService,
        logger: mockLogger,
      })
    );
  });

  beforeEach(() => {
    jest.resetAllMocks();
    mockHttpAuth.credentials.mockResolvedValue({
      principal: { type: 'user', userEntityRef },
    } as unknown as Awaited<ReturnType<HttpAuthService['credentials']>>);
  });

  describe('GET /oauth/status', () => {
    it('should report whether the calling user is connected', async () => {
      mockOAuthService.isConnected.mockResolvedValueOnce(true);

      const response = await request(app).get('/oauth/status');

      expect(response.status).toEqual(200);
      expect(response.body).toEqual({ connected: true, viewer: null });
      expect(mockOAuthService.isConnected).toHaveBeenCalledWith(userEntityRef);
    });

    it('should return viewer details when connected and getViewer is provided', async () => {
      const viewer = {
        id: 'alice',
        name: 'Alice Example',
        email: 'alice@example.com',
        admin: false,
        teams: ['platform'],
        identityProvider: 'GitHub',
        avatarURL: 'https://example.com/alice.png',
        validUntil: 1800000000,
      };
      const mockGetViewer = jest.fn().mockResolvedValueOnce(viewer);
      const appWithViewer = express().use(
        createOAuthRouter({
          httpAuth: mockHttpAuth,
          oauthService: mockOAuthService,
          logger: mockLogger,
          getViewer: mockGetViewer,
        })
      );
      mockOAuthService.getAccessToken.mockResolvedValueOnce('access-1');

      const response = await request(appWithViewer).get('/oauth/status');

      expect(response.status).toEqual(200);
      expect(response.body).toEqual({ connected: true, viewer });
      expect(mockOAuthService.isConnected).not.toHaveBeenCalled();
      expect(mockGetViewer).toHaveBeenCalledWith('access-1');
    });

    it('should report disconnected when getAccessToken throws SpaceliftNotConnectedError', async () => {
      const mockGetViewer = jest.fn();
      const appWithViewer = express().use(
        createOAuthRouter({
          httpAuth: mockHttpAuth,
          oauthService: mockOAuthService,
          logger: mockLogger,
          getViewer: mockGetViewer,
        })
      );
      mockOAuthService.getAccessToken.mockRejectedValueOnce(new SpaceliftNotConnectedError());

      const response = await request(appWithViewer).get('/oauth/status');

      expect(response.status).toEqual(200);
      expect(response.body).toEqual({ connected: false, viewer: null });
      expect(mockGetViewer).not.toHaveBeenCalled();
    });

    it('should report connected with null viewer when getViewer fails', async () => {
      const mockGetViewer = jest.fn().mockRejectedValueOnce(new Error('viewer query failed'));
      const appWithViewer = express().use(
        createOAuthRouter({
          httpAuth: mockHttpAuth,
          oauthService: mockOAuthService,
          logger: mockLogger,
          getViewer: mockGetViewer,
        })
      );
      mockOAuthService.getAccessToken.mockResolvedValueOnce('access-1');

      const response = await request(appWithViewer).get('/oauth/status');

      expect(response.status).toEqual(200);
      expect(response.body).toEqual({ connected: true, viewer: null });
      expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('viewer query failed'));
    });

    it('should return 401 when the caller is not authenticated', async () => {
      mockHttpAuth.credentials.mockRejectedValueOnce(
        Object.assign(new Error('Missing credentials'), { status: 401 })
      );

      const response = await request(app).get('/oauth/status');

      expect(response.status).toEqual(401);
      expect(response.body).toEqual({ error: 'Missing credentials' });
      expect(mockOAuthService.isConnected).not.toHaveBeenCalled();
    });
  });

  describe('GET /oauth/start', () => {
    it('should return the authorization URL for the calling user', async () => {
      const authorizationUrl = 'https://ishdril.app.spacelift.tf/oauth2/authorize?state=abc';
      mockOAuthService.createAuthorizationUrl.mockResolvedValueOnce(authorizationUrl);

      const response = await request(app).get('/oauth/start');

      expect(response.status).toEqual(200);
      expect(response.body).toEqual({ authorizationUrl });
      expect(mockOAuthService.createAuthorizationUrl).toHaveBeenCalledWith(userEntityRef);
    });

    it('should return the OAuth error status and code when Spacelift fails', async () => {
      mockOAuthService.createAuthorizationUrl.mockRejectedValueOnce(
        new SpaceliftOAuthError('registration failed', 502, 'server_error')
      );

      const response = await request(app).get('/oauth/start');

      expect(response.status).toEqual(502);
      expect(response.body).toEqual({ error: 'registration failed', code: 'server_error' });
    });

    it('should return 500 for unexpected errors', async () => {
      mockOAuthService.createAuthorizationUrl.mockRejectedValueOnce(new Error('boom'));

      const response = await request(app).get('/oauth/start');

      expect(response.status).toEqual(500);
      expect(response.body).toEqual({ error: 'boom' });
    });

    it('should hide the reason when an error has no message', async () => {
      mockOAuthService.createAuthorizationUrl.mockRejectedValueOnce({});

      const response = await request(app).get('/oauth/start');

      expect(response.status).toEqual(500);
      expect(response.body).toEqual({ error: 'An unexpected internal error occurred' });
    });
  });

  describe('GET /oauth/callback', () => {
    it('should complete the authorization, auto-close, and notify the opener', async () => {
      const appWithOrigin = express().use(
        createOAuthRouter({
          httpAuth: mockHttpAuth,
          oauthService: mockOAuthService,
          logger: mockLogger,
          appOrigin: 'http://localhost:3000',
        })
      );
      mockOAuthService.completeAuthorization.mockResolvedValueOnce(undefined);

      const response = await request(appWithOrigin).get('/oauth/callback?code=code-1&state=state-1');

      expect(response.status).toEqual(200);
      expect(response.type).toEqual('text/html');
      expect(response.text).toContain('Your Spacelift account is connected');
      expect(response.text).toContain('window.close()');
      expect(response.text).toContain('spacelift-oauth-connected');
      expect(response.text).toContain('http://localhost:3000');
      expect(mockOAuthService.completeAuthorization).toHaveBeenCalledWith({
        code: 'code-1',
        state: 'state-1',
        error: undefined,
      });
    });

    it('should auto-close without postMessage when appOrigin is not configured', async () => {
      mockOAuthService.completeAuthorization.mockResolvedValueOnce(undefined);

      const response = await request(app).get('/oauth/callback?code=code-1&state=state-1');

      expect(response.status).toEqual(200);
      expect(response.text).toContain('window.close()');
      expect(response.text).not.toContain('postMessage');
    });

    it('should show a fixed error page and never echo the query values', async () => {
      mockOAuthService.completeAuthorization.mockRejectedValueOnce(
        new SpaceliftOAuthError('bad state', 400, 'invalid_state')
      );

      const response = await request(app).get(
        '/oauth/callback?state=%3Cscript%3Ealert(1)%3C%2Fscript%3E'
      );

      expect(response.status).toEqual(400);
      expect(response.text).toContain('could not be connected');
      expect(response.text).not.toContain('<script>');
      expect(mockLogger.error).toHaveBeenCalledWith(
        'Error completing Spacelift connection:',
        expect.any(SpaceliftOAuthError)
      );
    });

    it('should pass Spacelift error responses to the service', async () => {
      mockOAuthService.completeAuthorization.mockRejectedValueOnce(
        new SpaceliftOAuthError('denied', 400, 'authorization_denied')
      );

      const response = await request(app).get('/oauth/callback?error=access_denied&state=state-1');

      expect(response.status).toEqual(400);
      expect(mockOAuthService.completeAuthorization).toHaveBeenCalledWith({
        code: undefined,
        state: 'state-1',
        error: 'access_denied',
      });
    });

    it('should show a 500 page for unexpected failures', async () => {
      mockOAuthService.completeAuthorization.mockRejectedValueOnce(new Error('db down'));

      const response = await request(app).get('/oauth/callback?code=code-1&state=state-1');

      expect(response.status).toEqual(500);
      expect(response.text).toContain('could not be connected');
    });
  });

  describe('POST /oauth/logout', () => {
    it('should disconnect the calling user', async () => {
      mockOAuthService.disconnect.mockResolvedValueOnce(undefined);

      const response = await request(app).post('/oauth/logout');

      expect(response.status).toEqual(204);
      expect(mockOAuthService.disconnect).toHaveBeenCalledWith(userEntityRef);
    });

    it('should return 500 when disconnecting fails', async () => {
      mockOAuthService.disconnect.mockRejectedValueOnce(new Error('db down'));

      const response = await request(app).post('/oauth/logout');

      expect(response.status).toEqual(500);
      expect(response.body).toEqual({ error: 'db down' });
    });
  });
});
