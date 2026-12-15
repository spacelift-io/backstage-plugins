import { TestDatabases } from '@backstage/backend-test-utils';
import path from 'path';
import { createOAuthStore, OAuthStore } from './oauthStore';

const migrationsDir = path.resolve(__dirname, '../../../migrations');
const databases = TestDatabases.create({ ids: ['SQLITE_3'] });

describe('createOAuthStore', () => {
  let store: OAuthStore;

  beforeEach(async () => {
    const knex = await databases.init('SQLITE_3');
    store = await createOAuthStore({ knex, migrationsDir });
  });

  describe('clients', () => {
    it('should return undefined for an unknown host', async () => {
      await expect(store.getClient('ishdril.app.spacelift.tf')).resolves.toBeUndefined();
    });

    it('should save and update the client for a host', async () => {
      await store.saveClient('host.test', { clientId: 'client-1', redirectUri: 'http://a/cb' });
      await store.saveClient('host.test', { clientId: 'client-2', redirectUri: 'http://b/cb' });

      await expect(store.getClient('host.test')).resolves.toEqual({
        clientId: 'client-2',
        redirectUri: 'http://b/cb',
      });
    });

    it('should delete a client', async () => {
      await store.saveClient('host.test', { clientId: 'client-1', redirectUri: 'http://a/cb' });
      await store.deleteClient('host.test');

      await expect(store.getClient('host.test')).resolves.toBeUndefined();
    });
  });

  describe('authorization states', () => {
    const expiresAt = new Date('2030-01-01T00:10:00Z');
    const authorizationState = {
      state: 'state-1',
      userEntityRef: 'user:default/alice',
      clientId: 'client-1',
      codeVerifier: 'verifier-1',
      expiresAt,
    };

    it('should return a state once and then forget it', async () => {
      await store.saveAuthorizationState(authorizationState);
      const now = new Date('2030-01-01T00:01:00Z');

      await expect(store.consumeAuthorizationState('state-1', now)).resolves.toEqual(
        authorizationState
      );
      await expect(store.consumeAuthorizationState('state-1', now)).resolves.toBeUndefined();
    });

    it('should not return an expired state', async () => {
      await store.saveAuthorizationState(authorizationState);
      const later = new Date('2030-01-01T01:00:00Z');

      await expect(store.consumeAuthorizationState('state-1', later)).resolves.toBeUndefined();
    });

    it('should return undefined for an unknown state', async () => {
      await expect(
        store.consumeAuthorizationState('missing', new Date())
      ).resolves.toBeUndefined();
    });

    it('should delete only expired states', async () => {
      await store.saveAuthorizationState(authorizationState);
      await store.saveAuthorizationState({
        ...authorizationState,
        state: 'state-2',
        expiresAt: new Date('2031-01-01T00:00:00Z'),
      });

      await store.deleteExpiredAuthorizationStates(new Date('2030-06-01T00:00:00Z'));

      await expect(
        store.consumeAuthorizationState('state-1', new Date('2030-01-01T00:01:00Z'))
      ).resolves.toBeUndefined();
      await expect(
        store.consumeAuthorizationState('state-2', new Date('2030-06-01T00:00:00Z'))
      ).resolves.toMatchObject({ state: 'state-2' });
    });
  });

  describe('user tokens', () => {
    const tokens = {
      userEntityRef: 'user:default/alice',
      clientId: 'client-1',
      accessToken: 'encrypted-access',
      accessTokenExpiresAt: new Date('2030-01-01T10:00:00Z'),
      refreshToken: 'encrypted-refresh',
      scope: 'graphql:read graphql:write',
    };

    it('should return undefined when the user has no tokens', async () => {
      await expect(store.getUserTokens('user:default/nobody')).resolves.toBeUndefined();
    });

    it('should save tokens and read them back', async () => {
      await store.saveUserTokens(tokens);

      await expect(store.getUserTokens(tokens.userEntityRef)).resolves.toEqual(tokens);
    });

    it('should overwrite tokens for the same user', async () => {
      await store.saveUserTokens(tokens);
      await store.saveUserTokens({ ...tokens, accessToken: 'newer-access', scope: undefined });

      await expect(store.getUserTokens(tokens.userEntityRef)).resolves.toEqual({
        ...tokens,
        accessToken: 'newer-access',
        scope: undefined,
      });
    });

    it('should delete tokens for a user', async () => {
      await store.saveUserTokens(tokens);
      await store.deleteUserTokens(tokens.userEntityRef);

      await expect(store.getUserTokens(tokens.userEntityRef)).resolves.toBeUndefined();
    });
  });
});
