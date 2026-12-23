import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('order list supports validated date, table and payment status filters', async () => {
  const source = await readFile(new URL('../controllers/adminOrderController.js', import.meta.url), 'utf8');
  assert.match(source, /validDateOnly\(dateFrom\)/);
  assert.match(source, /validDateOnly\(dateTo\)/);
  assert.match(source, /INVALID_DATE_RANGE/);
  assert.match(source, /\.gte\('created_at', vnStart\(dateFrom\)\)/);
  assert.match(source, /\.lt\('created_at', vnStart\(nextDate\(dateTo\)\)\)/);
  assert.match(source, /\.eq\('payments\.status', paymentStatus\)/);
  assert.match(source, /\.eq\('table_id', tableId\)/);
});

test('order detail validates IDs and sorts payment and status history chronologically', async () => {
  const source = await readFile(new URL('../controllers/adminOrderController.js', import.meta.url), 'utf8');
  assert.match(source, /UUID\.test\(req\.params\.id\)/);
  assert.match(source, /data\.order_events = .*sort/);
  assert.match(source, /data\.payments = .*sort/);
});

test('staff UI offers order details, legal next-status steps and periodic refresh', async () => {
  const source = await readFile(new URL('../../frontend/admin/js/orders.js', import.meta.url), 'utf8');
  assert.match(source, /data-order-detail/);
  assert.match(source, /nextStatus/);
  assert.match(source, /\/api\/admin\/orders\/.*\/status/);
  assert.match(source, /\/api\/admin\/orders\/.*\/cancel/);
  assert.match(source, /setInterval\(\(\) =>/);
  assert.match(source, /20000/);
});

test('staff UI sends date and payment filters to the backend', async () => {
  const source = await readFile(new URL('../../frontend/admin/js/orders.js', import.meta.url), 'utf8');
  assert.match(source, /query\.set\('date_from'/);
  assert.match(source, /query\.set\('date_to'/);
  assert.match(source, /query\.set\('payment_status'/);
});
