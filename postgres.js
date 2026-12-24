const {Pool} = require('pg');
const {X509Certificate} = require('node:crypto');

function connectionOptions(connectionString, caPem = process.env.POSTGRES_CA_CERT) {
  const url = new URL(connectionString);
  // Do not let a URL query parameter override certificate verification.
  for (const key of [...url.searchParams.keys()]) {
    if (key.startsWith('ssl') || key === 'uselibpqcompat') url.searchParams.delete(key);
  }
  const ssl = {rejectUnauthorized: true};
  if (caPem !== undefined) {
    const pem = caPem.replace(/\\n/g, '\n').trim();
    const pattern = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;
    const certificates = pem.match(pattern);
    try {
      if (!certificates || pem.replace(pattern, '').trim() || certificates.some(cert => !new X509Certificate(cert).ca)) throw new Error();
    } catch {
      throw Object.assign(new Error('POSTGRES_CA_CERT must contain one or more PEM-encoded CA certificates.'), {code: 'INVALID_POSTGRES_CA_CERT'});
    }
    ssl.ca = certificates;
  }
  return {connectionString: url.toString(), ssl};
}

function postgres(connectionString) {
  const pool = new Pool({...connectionOptions(connectionString), max: 3, connectionTimeoutMillis: 8000, idleTimeoutMillis: 10000, allowExitOnIdle: true});
  pool.on('error', err => console.error('Idle database connection failed:', err.code || err.name));
  async function execute(client, {sql, args}) {
    let index = 0;
    const query = sql.replace(/\?/g, () => `$${++index}`)
      .replace(/\b(FROM|JOIN|INTO|UPDATE|EXISTS|ON|REFERENCES|ALTER TABLE) (users|sessions|lists|items|attempts|shares|reminders|reminder_runs)\b/gi, '$1 daylist_private.$2');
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
module.exports.connectionOptions = connectionOptions;
