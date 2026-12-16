import test from 'node:test';
import assert from 'node:assert';
import { sanitizeBarcode, fetchWithTimeout, UPSTREAM_TIMEOUT_MS, SCRAPER_TIMEOUT_MS } from './server.js';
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

test('sanitizeBarcode edge cases: non-string, empty, prefix preservation', () => {
  // non-string inputs
  for (const v of [null, undefined, 123, 0, NaN, {}, [], true, false]) {
    assert.strictEqual(sanitizeBarcode(v), '', `expected '' for ${String(v)}`);
  }
  // empty / whitespace-only / no digits
  assert.strictEqual(sanitizeBarcode(''), '');
  assert.strictEqual(sanitizeBarcode('   '), '');
  assert.strictEqual(sanitizeBarcode('\t\n'), '');
  assert.strictEqual(sanitizeBarcode('no-digits'), '');
  assert.strictEqual(sanitizeBarcode('---'), '');
  // tmdb_/mb_ prefixes preserved verbatim (including hyphens/uuid chars), even with surrounding space
  assert.strictEqual(sanitizeBarcode('tmdb_550'), 'tmdb_550');
  assert.strictEqual(sanitizeBarcode('  tmdb_27205  '), 'tmdb_27205');
  assert.strictEqual(sanitizeBarcode('mb_12345-abc-def'), 'mb_12345-abc-def');
  assert.strictEqual(sanitizeBarcode('mb_b849159e-9457-432c-af4a-5a24955aa661'), 'mb_b849159e-9457-432c-af4a-5a24955aa661');
  // prefix check is case-sensitive: TMDB_ is not preserved, digits extracted
  assert.strictEqual(sanitizeBarcode('TMDB_550'), '550');
  // normal barcodes: non-digits stripped, leading zeros kept
  assert.strictEqual(sanitizeBarcode('024543044796'), '024543044796');
  assert.strictEqual(sanitizeBarcode('978-0-14-312774-1'), '9780143127741');
  assert.strictEqual(sanitizeBarcode('UPC 0 12345 67890 5'), '012345678905');
});

test('/api/health shape', async (t) => {
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const res = await fetch(`${base}/api/health`);
  assert.strictEqual(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /application\/json/);
  const body = await res.json();
  assert.deepStrictEqual(Object.keys(body).sort(), ['status', 'success', 'timestamp']);
  assert.strictEqual(body.success, true);
  assert.strictEqual(body.status, 'ok');
  assert.ok(!Number.isNaN(Date.parse(body.timestamp)), 'timestamp must be a parseable date');
});

test('fetchWithTimeout constants and abort behaviour', async () => {
  assert.strictEqual(UPSTREAM_TIMEOUT_MS, 8000);
  assert.strictEqual(SCRAPER_TIMEOUT_MS, 5000);
  assert.strictEqual(typeof fetchWithTimeout, 'function');
  // A 1ms timeout against a slow endpoint must abort with AbortError (offline-safe: uses data: URL that never resolves quickly? use example via abort of delayed local server)
  const { createServer } = await import('node:http');
  const slow = createServer(() => { /* never respond */ });
  await new Promise((r) => slow.listen(0, r));
  try {
    await assert.rejects(
      fetchWithTimeout(`http://127.0.0.1:${slow.address().port}/slow`, {}, 50),
      (err) => err.name === 'AbortError'
    );
  } finally {
    slow.closeAllConnections?.();
    await new Promise((r) => slow.close(r));
  }
});
