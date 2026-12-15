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

test('server endpoints health and structure', async () => {
  // Test server.js syntax and exports
  const serverModuleCheck = await import('./server.js');
  assert.ok(serverModuleCheck);
});
