import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { sanitizeBarcode, fetchWithTimeout, UPSTREAM_TIMEOUT_MS, SCRAPER_TIMEOUT_MS, pruneCache, MAX_CACHE_ENTRIES } from './server.js';
import app from './server.js';

// Load the REAL pure helpers from public/app.js (top-level functions +
// globalThis.__aurascanHistoryHelpers) in an isolated vm context with no DOM.
function loadHistoryHelpers() {
  const src = readFileSync(new URL('./public/app.js', import.meta.url), 'utf8');
  const ctx = { globalThis: {}, document: { addEventListener: () => {} } };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  assert.ok(ctx.globalThis.__aurascanHistoryHelpers, 'app.js must expose __aurascanHistoryHelpers');
  return ctx.globalThis.__aurascanHistoryHelpers;
}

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

  const { filterHistory } = loadHistoryHelpers();

  assert.strictEqual(filterHistory(history, 'dune').length, 1);
  assert.strictEqual(filterHistory(history, 'tmdb_603').length, 1);
  assert.strictEqual(filterHistory(history, 'unknown').length, 0);
  // empty/whitespace query returns a copy of the full list; non-array expected
  assert.strictEqual(filterHistory(history, '').length, 3);
  assert.strictEqual(filterHistory(history, '   ').length, 3);
  // NB: filterHistory runs in a vm context, so results are cross-realm arrays;
  // assert on length/contents rather than realm-sensitive deepStrictEqual.
  assert.strictEqual(filterHistory(null, 'dune').length, 0);
  assert.strictEqual(filterHistory(undefined, '').length, 0);
  const copy = filterHistory(history, '');
  assert.notStrictEqual(copy, history);
  assert.strictEqual(copy.length, 3);
  assert.strictEqual(copy[0].title, 'The Matrix');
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
  assert.strictEqual(health.headers.get('x-content-type-options'), 'nosniff');
  assert.strictEqual(health.headers.get('referrer-policy'), 'no-referrer');
  assert.strictEqual(health.headers.get('x-frame-options'), 'DENY');
  const healthBody = await health.json();
  assert.strictEqual(healthBody.success, true);
  assert.strictEqual(healthBody.status, 'ok');

  const sw = await fetch(`${base}/sw.js`);
  assert.strictEqual(sw.status, 200);
  assert.match(sw.headers.get('cache-control') || '', /no-cache/);
  assert.strictEqual(sw.headers.get('x-content-type-options'), 'nosniff');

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

test('historyToCSV: header, fields and CSV escaping (quotes/commas/newlines)', () => {
  const { historyToCSV } = loadHistoryHelpers();
  const items = [
    { barcode: '9780143127741', title: 'The "Quoted", Title', creator: 'Smith, Jane', type: 'book', date: 'Dec 15', timestamp: '10:30 AM' },
    { barcode: 'tmdb_603', title: 'Line1\nLine2', creator: 'C:\r\nDir', type: 'movie', date: 'Dec 14', timestamp: '9:00 PM' },
    { barcode: 'mb_123', title: 'Plain Title', type: 'music' }
  ];
  const csv = historyToCSV(items);
  const lines = csv.split('\n');
  assert.strictEqual(lines[0], 'Barcode,Title,Creator,Type,Date,Time');
  assert.strictEqual(lines[1], '9780143127741,"The ""Quoted"", Title","Smith, Jane",book,Dec 15,10:30 AM');
  // Row 2 contains an embedded newline + CRLF inside quoted fields: raw output must keep them escaped inside quotes.
  assert.ok(csv.includes('"Line1\nLine2"'));
  assert.ok(csv.includes('"C:\r\nDir"'));
  assert.ok(csv.includes('tmdb_603'));
  // header + 3 rows, but row 2 embeds LF (splits 1->2) + CRLF (splits +1 again) => 6 segments
  assert.strictEqual(csv.split('\n').length, 6);
  // Missing fields render as empty cells (no 'undefined'/'null' leaks)
  assert.ok(csv.includes('mb_123,Plain Title,,music,,'));
  assert.ok(!csv.includes('undefined') && !csv.includes('null'));
});

test('history export: empty filtered list is a graceful no-op (header-only CSV, empty JSON)', () => {
  const { filterHistory, historyToCSV, historyToJSON } = loadHistoryHelpers();
  const history = [
    { barcode: '9780441172719', title: 'Dune', type: 'book' }
  ];
  const filtered = filterHistory(history, 'no-such-item');
  assert.strictEqual(filtered.length, 0);
  assert.strictEqual(historyToCSV(filtered), 'Barcode,Title,Creator,Type,Date,Time');
  assert.strictEqual(historyToCSV([]), 'Barcode,Title,Creator,Type,Date,Time');
  assert.strictEqual(historyToCSV(null), 'Barcode,Title,Creator,Type,Date,Time');
  assert.strictEqual(historyToJSON([]), '[]');
  assert.strictEqual(historyToJSON(null), '[]');
  const json = historyToJSON(history);
  assert.strictEqual(JSON.parse(json).length, 1);
  assert.strictEqual(JSON.parse(json)[0].title, 'Dune');
});

test('styles.css defines .small-input for the history search input (regression)', () => {
  const css = readFileSync(new URL('./public/styles.css', import.meta.url), 'utf8');
  const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8');
  // index.html uses class="small-input" on #history-search-input; the rule must exist or the input renders unstyled
  assert.match(html, /id="history-search-input"[^>]*class="small-input"|class="small-input"[^>]*id="history-search-input"/);
  const rule = css.match(/\.small-input\s*\{([^}]*)\}/);
  assert.ok(rule, 'styles.css must define a .small-input rule');
  assert.match(rule[1], /border-radius/);
  assert.match(rule[1], /background/);
  assert.match(rule[1], /font-size/);
  // History header (search + export/clear buttons) must wrap instead of overflowing at narrow widths
  assert.match(css, /\.history-card\s+\.card-header\s*\{[^}]*flex-wrap:\s*wrap/);
  // Service worker cache bumped so precached styles.css clients receive the fix
  const sw = readFileSync(new URL('./public/sw.js', import.meta.url), 'utf8');
  assert.match(sw, /aurascan-v3/);
  assert.match(sw, /aurascan-runtime-v3/);
});

test('pruneCache caps persisted cache at 500, pruning oldest by timestamp', () => {
  assert.strictEqual(MAX_CACHE_ENTRIES, 500);
  assert.strictEqual(typeof pruneCache, 'function');

  // At/under cap: untouched (same reference)
  const small = { a: { title: 'A' }, b: { title: 'B' } };
  assert.strictEqual(pruneCache(small, 500), small);
  assert.deepStrictEqual(pruneCache(null), {});
  assert.deepStrictEqual(pruneCache(undefined), {});

  // Over cap with timestamps: oldest pruned first, newest kept
  const timed = {};
  for (let i = 0; i < 600; i++) {
    timed[`k${i}`] = { title: `Item ${i}`, timestamp: i * 1000 };
  }
  const pruned = pruneCache(timed, 500);
  assert.strictEqual(Object.keys(pruned).length, 500);
  assert.ok(!pruned.k0 && !pruned.k99, 'oldest 100 entries must be removed');
  assert.ok(pruned.k100 && pruned.k599, 'newest 500 entries must be kept');
  assert.strictEqual(Object.keys(timed).length, 600, 'input must not be mutated');

  // Over cap without timestamps: earliest-inserted pruned (safe fallback)
  const untimed = {};
  for (let i = 0; i < 10; i++) untimed[`u${i}`] = { title: `U${i}` };
  const prunedUntimed = pruneCache(untimed, 3);
  assert.deepStrictEqual(Object.keys(prunedUntimed), ['u7', 'u8', 'u9']);

  // Default cap is 500 for a 501-entry cache
  const big = {};
  for (let i = 0; i < 501; i++) big[`b${i}`] = { timestamp: i };
  assert.strictEqual(Object.keys(pruneCache(big)).length, 500);
});
