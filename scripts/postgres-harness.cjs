// Run the API suite against the real PostgreSQL engine in-process. This
// substitutes only the network transport; TLS options have separate tests.
const {PGlite} = require('@electric-sql/pglite');
const pg = require('pg');
const db = new PGlite();
pg.Pool = class {
  on() {}
  async query(sql, args) {
    const result = await db.query(sql, args);
    return {...result, rowCount: result.affectedRows};
  }
  async connect() { return {query: this.query, release() {}}; }
};
process.env.POSTGRES_URL = 'postgres://localhost/daylist';
