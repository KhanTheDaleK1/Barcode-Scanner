import test from 'node:test';
import assert from 'node:assert';
import { sanitizeBarcode } from './server.js';
import app from './server.js';

test('barcode validation and parsing logic', () => {
  assert.strictEqual(sanitizeBarcode('  9780143127741  '), '9780143127741');
  assert.strictEqual(sanitizeBarcode('UPC: 075678689128'), '075678689128');
  assert.strictEqual(sanitizeBarcode('tmdb_550'), 'tmdb_550');
  assert.strictEqual(sanitizeBarcode('mb_12345-abc'), 'mb_12345-abc');
  assert.strictEqual(sanitizeBarcode(''), '');
  assert.strictEqual(sanitizeBarcode('no-digits'), '');
  assert.strictEqual(sanitizeBarcode(null), '');
  assert.strictEqual(sanitizeBarcode(undefined), '');
  assert.strictEqual(sanitizeBarcode(123), '');
});

test('history filtering helper logic', () => {
  const history = [
    { title: 'The Matrix', barcode: 'tmdb_603', type: 'movie' },
    { title: 'Dune', barcode: '9780441172719', type: 'book' },
    { title: 'Random Access Memories', barcode: 'mb_123', type: 'music' }
  ];

  const filterHistory = (list, query) => {
    const q = query.toLowerCase();
    return list.filter(item => String(item.title || '').toLowerCase().includes(q) || String(item.barcode || '').includes(q));
  };

  assert.strictEqual(filterHistory(history, 'dune').length, 1);
  assert.strictEqual(filterHistory(history, 'tmdb_603').length, 1);
  assert.strictEqual(filterHistory(history, 'unknown').length, 0);
});

test('server imports without binding a port', () => {
  assert.ok(app);
  assert.strictEqual(typeof app, 'function');
});

test('HTTP endpoints: health, validation, 404 JSON, SPA fallback', async (t) => {
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  const health = await fetch(`${base}/api/health`);
  assert.strictEqual(health.status, 200);
  const healthBody = await health.json();
  assert.strictEqual(healthBody.success, true);
  assert.strictEqual(healthBody.status, 'ok');

  const badLookup = await fetch(`${base}/api/lookup/abc`);
  assert.strictEqual(badLookup.status, 400);
  assert.strictEqual((await badLookup.json()).success, false);

  const badSearch = await fetch(`${base}/api/search`);
  assert.strictEqual(badSearch.status, 400);
  assert.strictEqual((await badSearch.json()).success, false);

  const unknownApi = await fetch(`${base}/api/does-not-exist`);
  assert.strictEqual(unknownApi.status, 404);
  assert.strictEqual((await unknownApi.json()).success, false);

  const spa = await fetch(`${base}/some/client/route`);
  assert.strictEqual(spa.status, 200);
  assert.match(await spa.text(), /AuraScan/);
});
