import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('payment confirmation route is protected for staff and owner', async () => {
  const routes = await readFile(new URL('../routes/paymentRoutes.js', import.meta.url), 'utf8');
  assert.match(routes, /router\.use\(authenticate, requireRole\('STAFF', 'OWNER'\)\)/);
  assert.match(routes, /router\.patch\('\/:id\/confirm'/);
});

test('payment confirmation validates ID and uses the transactional RPC', async () => {
  const controller = await readFile(new URL('../controllers/paymentController.js', import.meta.url), 'utf8');
  assert.match(controller, /paymentIdSchema = z\.string\(\)\.uuid\(\)/);
  assert.match(controller, /supabase\.rpc\('confirm_payment'/);
  assert.match(controller, /current\.status === 'paid'/);
  assert.doesNotMatch(controller, /return fail\(res, 500, 'DB_ERROR', m\)/);
});

test('payment confirmation RPC records an audit entry in the same transaction', async () => {
  const sql = await readFile(new URL('../../database/migrations/20261228_payment_confirmation_audit.sql', import.meta.url), 'utf8');
  assert.match(sql, /update public\.payments[\s\S]+status = 'paid'[\s\S]+confirmed_by = p_actor[\s\S]+paid_at = now\(\)/i);
  assert.match(sql, /insert into public\.audit_logs/i);
  assert.match(sql, /'PAYMENT_CONFIRMED'/);
});
