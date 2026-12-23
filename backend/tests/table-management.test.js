import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('table management routes are OWNER-only', async () => {
  const routes = await readFile(new URL('../routes/adminTableRoutes.js', import.meta.url), 'utf8');
  assert.match(routes, /router\.use\(authenticate, requireRole\('OWNER'\)\)/);
  assert.match(routes, /router\.post\('\/:id\/reset-qr', c\.resetQr\)/);
});

test('table controller soft-hides only empty tables and rotates QR tokens', async () => {
  const source = await readFile(new URL('../controllers/adminTableController.js', import.meta.url), 'utf8');
  assert.match(source, /parsed\.data\.is_active === false && current\.status !== 'empty'/);
  assert.match(source, /randomBytes\(16\)\.toString\('hex'\)/);
  assert.match(source, /current\.status !== 'empty'/);
  assert.match(source, /table\.qr\.reset/);
  assert.match(source, /customerUrl\(table\.qr_token\)/);
  assert.doesNotMatch(source, /\.delete\(/);
});

test('admin server mounts table management API', async () => {
  const source = await readFile(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(source, /adminTableRoutes/);
  assert.match(source, /app\.use\('\/api\/admin\/tables', adminTableRoutes\)/);
});

test('table page generates customer QR from configured customer URL and warns before reset', async () => {
  const source = await readFile(new URL('../../frontend/admin/js/tables.js', import.meta.url), 'utf8');
  assert.match(source, /new QRCode/);
  assert.match(source, /customer_url/);
  assert.match(source, /Mã cũ sẽ mất hiệu lực ngay/);
  assert.match(source, /\/reset-qr/);
  assert.match(source, /window\.print\(\)/);
});
