import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('manual payment routes require authenticated staff or owner', async () => {
  const routes = await readFile(new URL('../routes/billingRoutes.js', import.meta.url), 'utf8');
  assert.match(routes, /router\.post\('\/orders\/:id\/payments', authenticate, requireRole\('STAFF', 'OWNER'\), pay\.setMethod\)/);
  assert.match(routes, /router\.patch\('\/payments\/:id\/confirm', authenticate, requireRole\('STAFF', 'OWNER'\), pay\.confirm\)/);
});

test('payment confirmation uses database RPC and authenticated actor, not client amount', async () => {
  const source = await readFile(new URL('../controllers/paymentController.js', import.meta.url), 'utf8');
  assert.match(source, /supabase\.rpc\('confirm_payment'/);
  assert.match(source, /p_actor:\s*req\.user\.id/);
  assert.doesNotMatch(source, /req\.body\.amount/);
  assert.match(source, /confirmed_by|payment\.confirm/);
});

test('payment method changes validate order ID and never accept client-controlled amount', async () => {
  const source = await readFile(new URL('../controllers/paymentController.js', import.meta.url), 'utf8');
  assert.match(source, /orderIdSchema\.safeParse\(req\.params\.id\)/);
  assert.match(source, /paymentIdSchema\.safeParse\(req\.params\.id\)/);
  assert.match(source, /\.update\(\{ method: parsed\.data\.method, status: nextStatus \}\)/);
  assert.doesNotMatch(source, /\.insert\(\{[^}]*amount:\s*req\.body/i);
});

test('order list returns payment confirmation metadata to staff UI', async () => {
  const source = await readFile(new URL('../controllers/adminOrderController.js', import.meta.url), 'utf8');
  assert.match(source, /payments(?:!inner)?\(id,method,status,amount,paid_at,confirmed_by,created_at\)/);
});

test('staff order screen warns before confirming cash or bank transfer and renders payment status', async () => {
  const source = await readFile(new URL('../../frontend/admin/js/orders.js', import.meta.url), 'utf8');
  assert.match(source, /đã kiểm tra ứng dụng ngân hàng/);
  assert.match(source, /Xác nhận đã thu/);
  assert.match(source, /paymentLabels/);
  assert.match(source, /\/api\/admin\/payments\//);
});
