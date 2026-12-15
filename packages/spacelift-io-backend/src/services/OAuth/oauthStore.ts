import type { DatabaseService } from '@backstage/backend-plugin-api';

type Knex = Awaited<ReturnType<DatabaseService['getClient']>>;

export type RegisteredClient = {
  clientId: string;
  redirectUri: string;
};

export type AuthorizationState = {
  state: string;
  userEntityRef: string;
  clientId: string;
  codeVerifier: string;
  expiresAt: Date;
};

/**
 * Tokens are stored encrypted. The store never sees plaintext tokens.
 */
export type StoredUserTokens = {
  userEntityRef: string;
  clientId: string;
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  scope?: string;
};

export type OAuthStore = {
  getClient: (host: string) => Promise<RegisteredClient | undefined>;
  saveClient: (host: string, client: RegisteredClient) => Promise<void>;
  deleteClient: (host: string) => Promise<void>;
  saveAuthorizationState: (authorizationState: AuthorizationState) => Promise<void>;
  /** Returns and deletes the state, so each callback can be used once. */
  consumeAuthorizationState: (state: string, now: Date) => Promise<AuthorizationState | undefined>;
  deleteExpiredAuthorizationStates: (now: Date) => Promise<void>;
  getUserTokens: (userEntityRef: string) => Promise<StoredUserTokens | undefined>;
  saveUserTokens: (tokens: StoredUserTokens) => Promise<void>;
  deleteUserTokens: (userEntityRef: string) => Promise<void>;
};

type ClientRow = { host: string; client_id: string; redirect_uri: string };
type StateRow = {
  state: string;
  user_entity_ref: string;
  client_id: string;
  code_verifier: string;
  expires_at: Date | number | string;
};
type UserTokenRow = {
  user_entity_ref: string;
  client_id: string;
  access_token: string;
  access_token_expires_at: Date | number | string;
  refresh_token: string;
  scope: string | null;
};

// Drivers return timestamps as Date, epoch numbers or strings depending on the database.
const toDate = (value: Date | number | string): Date => new Date(value);

export async function createOAuthStore({
  knex,
  migrationsDir,
}: {
  knex: Knex;
  migrationsDir: string;
}): Promise<OAuthStore> {
  await knex.migrate.latest({ directory: migrationsDir });

  return {
    getClient: async host => {
      const row = await knex<ClientRow>('oauth_clients').where({ host }).first();
      return row ? { clientId: row.client_id, redirectUri: row.redirect_uri } : undefined;
    },
    saveClient: async (host, client) => {
      await knex('oauth_clients')
        .insert({ host, client_id: client.clientId, redirect_uri: client.redirectUri })
        .onConflict('host')
        .merge(['client_id', 'redirect_uri']);
    },
    deleteClient: async host => {
      await knex('oauth_clients').where({ host }).delete();
    },
    saveAuthorizationState: async authorizationState => {
      await knex.transaction(async trx => {
        await trx('oauth_states')
          .where({ user_entity_ref: authorizationState.userEntityRef })
          .delete();
        await trx('oauth_states').insert({
          state: authorizationState.state,
          user_entity_ref: authorizationState.userEntityRef,
          client_id: authorizationState.clientId,
          code_verifier: authorizationState.codeVerifier,
          expires_at: authorizationState.expiresAt,
        });
      });
    },
    consumeAuthorizationState: async (state, now) => {
      const row = await knex.transaction(async trx => {
        const found = await trx<StateRow>('oauth_states').where({ state }).first();
        if (found) {
          await trx('oauth_states').where({ state }).delete();
        }
        return found;
      });

      if (!row || toDate(row.expires_at) <= now) {
        return undefined;
      }

      return {
        state: row.state,
        userEntityRef: row.user_entity_ref,
        clientId: row.client_id,
        codeVerifier: row.code_verifier,
        expiresAt: toDate(row.expires_at),
      };
    },
    deleteExpiredAuthorizationStates: async now => {
      await knex('oauth_states').where('expires_at', '<=', now).delete();
    },
    getUserTokens: async userEntityRef => {
      const row = await knex<UserTokenRow>('oauth_user_tokens')
        .where({ user_entity_ref: userEntityRef })
        .first();
      if (!row) {
        return undefined;
      }
      return {
        userEntityRef: row.user_entity_ref,
        clientId: row.client_id,
        accessToken: row.access_token,
        accessTokenExpiresAt: toDate(row.access_token_expires_at),
        refreshToken: row.refresh_token,
        scope: row.scope ?? undefined,
      };
    },
    saveUserTokens: async tokens => {
      const values = {
        user_entity_ref: tokens.userEntityRef,
        client_id: tokens.clientId,
        access_token: tokens.accessToken,
        access_token_expires_at: tokens.accessTokenExpiresAt,
        refresh_token: tokens.refreshToken,
        scope: tokens.scope ?? null,
        updated_at: new Date(),
      };
      await knex('oauth_user_tokens')
        .insert(values)
        .onConflict('user_entity_ref')
        .merge();
    },
    deleteUserTokens: async userEntityRef => {
      await knex('oauth_user_tokens').where({ user_entity_ref: userEntityRef }).delete();
    },
  };
}
