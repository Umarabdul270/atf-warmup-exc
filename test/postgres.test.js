const {test} = require('node:test');
const assert = require('node:assert/strict');
const {rootCertificates} = require('node:tls');
const {connectionOptions} = require('../postgres');
const url = 'postgres://localhost/daylist?sslmode=disable&sslrootcert=ignored&uselibpqcompat=true&application_name=daylist';

test('PostgreSQL verifies TLS by default and ignores URL TLS overrides', () => {
  const options = connectionOptions(url);
  assert.deepEqual(options.ssl, {rejectUnauthorized: true});
  assert.equal(new URL(options.connectionString).search, '?application_name=daylist');
});

test('PostgreSQL accepts a PEM CA bundle without disabling verification', () => {
  const expected = rootCertificates.slice(0, 2).map(cert => cert.trim());
  for (const pem of [expected.join('\n'), expected.join('\\n').replace(/\n/g, '\\n')]) {
    assert.deepEqual(connectionOptions(url, pem).ssl, {rejectUnauthorized: true, ca: expected});
  }
});

test('invalid or empty CA configuration fails explicitly', () => {
  for (const pem of ['', 'not a certificate', rootCertificates[0] + '\ninvalid']) {
    assert.throws(() => connectionOptions(url, pem), {code: 'INVALID_POSTGRES_CA_CERT'});
  }
});
