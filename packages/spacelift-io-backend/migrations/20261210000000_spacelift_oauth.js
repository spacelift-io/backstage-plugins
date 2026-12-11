/**
 * @param {import('knex').Knex} knex
 */
exports.up = async function up(knex) {
  await knex.schema.createTable('oauth_clients', table => {
    table.string('host').primary();
    table.string('client_id').notNullable();
    table.string('redirect_uri').notNullable();
    table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('oauth_states', table => {
    table.string('state', 128).primary();
    table.string('user_entity_ref', 255).notNullable();
    table.string('client_id').notNullable();
    table.string('code_verifier', 128).notNullable();
    table.timestamp('expires_at').notNullable();
  });

  await knex.schema.createTable('oauth_user_tokens', table => {
    table.string('user_entity_ref', 255).primary();
    table.string('client_id').notNullable();
    table.text('access_token').notNullable();
    table.timestamp('access_token_expires_at').notNullable();
    table.text('refresh_token').notNullable();
    table.string('scope');
    table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
  });
};

/**
 * @param {import('knex').Knex} knex
 */
exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('oauth_user_tokens');
  await knex.schema.dropTableIfExists('oauth_states');
  await knex.schema.dropTableIfExists('oauth_clients');
};
