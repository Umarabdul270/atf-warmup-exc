const {Pool} = require('pg');

function postgres(connectionString) {
  const url = new URL(connectionString);
  // Do not let a URL query parameter override certificate verification.
  for (const key of [...url.searchParams.keys()]) {
    if (key.startsWith('ssl') || key === 'uselibpqcompat') url.searchParams.delete(key);
  }
  const pool = new Pool({connectionString: url.toString(), ssl: {rejectUnauthorized: true}, max: 3, connectionTimeoutMillis: 8000, idleTimeoutMillis: 10000, allowExitOnIdle: true});
  pool.on('error', err => console.error('Idle database connection failed:', err.code || err.name));
  async function execute(client, {sql, args}) {
    let index = 0;
    const query = sql.replace(/\?/g, () => `$${++index}`)
      .replace(/\b(FROM|JOIN|INTO|UPDATE|EXISTS|ON|REFERENCES) (users|sessions|lists|items|attempts)\b/gi, '$1 daylist_private.$2');
    const result = await client.query(query, args);
    return {rows: result.rows, rowsAffected: result.rowCount};
  }
  return {
    execute: statement => execute(pool, statement),
    async batch(statements, mode) {
      const client = await pool.connect();
      try {
        await client.query(mode === 'read' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
        const results = [];
        for (const statement of statements) results.push(await execute(client, typeof statement === 'string' ? {sql: statement} : statement));
        await client.query('COMMIT');
        return results;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }
  };
}
module.exports = postgres;
