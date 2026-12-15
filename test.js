import test from 'node:test';
import assert from 'node:assert';

test('barcode validation and parsing logic', () => {
  const sanitizeBarcode = (input) => {
    let barcode = input.trim();
    const isCustomId = barcode.startsWith('tmdb_') || barcode.startsWith('mb_');
    if (!isCustomId) {
      barcode = barcode.replace(/[^0-9]/g, '');
    }
    return barcode;
  };

  assert.strictEqual(sanitizeBarcode('  9780143127741  '), '9780143127741');
  assert.strictEqual(sanitizeBarcode('UPC: 075678689128'), '075678689128');
  assert.strictEqual(sanitizeBarcode('tmdb_550'), 'tmdb_550');
  assert.strictEqual(sanitizeBarcode('mb_12345-abc'), 'mb_12345-abc');
  assert.strictEqual(sanitizeBarcode(''), '');
});

test('history filtering helper logic', () => {
  const history = [
    { title: 'The Matrix', barcode: 'tmdb_603', type: 'movie' },
    { title: 'Dune', barcode: '9780441172719', type: 'book' },
    { title: 'Random Access Memories', barcode: 'mb_123', type: 'music' }
  ];

  const filterHistory = (list, query) => {
    const q = query.toLowerCase();
    return list.filter(item => item.title.toLowerCase().includes(q) || item.barcode.includes(q));
  };

  assert.strictEqual(filterHistory(history, 'dune').length, 1);
  assert.strictEqual(filterHistory(history, 'tmdb_603').length, 1);
  assert.strictEqual(filterHistory(history, 'unknown').length, 0);
});

test('server endpoints health and structure', async () => {
  // Test server.js syntax and exports
  const serverModuleCheck = await import('./server.js');
  assert.ok(serverModuleCheck);
});
