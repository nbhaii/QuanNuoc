import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('migration protects one active order per table in the database', async () => {
  const sql = await readFile(new URL('../../database/migrations/20261223_one_open_order_per_table.sql', import.meta.url), 'utf8');
  assert.match(sql, /create unique index[\s\S]+where table_id is not null\s+and status not in \('completed',\s*'cancelled'\)/i);
  assert.match(sql, /TABLE_HAS_OPEN_ORDER/);
  assert.match(sql, /for update/i);
  assert.match(sql, /DUPLICATE_OPEN_ORDERS_EXIST/);
});
test('cancellation migration updates payment state transactionally', async () => {
  const sql = await readFile(new URL('../../database/migrations/20261223_payment_cancel_sync.sql', import.meta.url), 'utf8');
  assert.match(sql, /add value if not exists 'cancelled'/i);
  assert.match(sql, /status = case when status = 'paid' then 'refunded'/i);
  assert.match(sql, /else 'cancelled'/i);
  assert.match(sql, /CANCEL_REASON_REQUIRED/);
});
test('public tracking query explicitly selects only public order fields', async () => {
  const source = await readFile(new URL('../controllers/orderController.js', import.meta.url), 'utf8');
  assert.match(source, /\.select\('id, order_code, order_type, status, total_amount, created_at/);
  const publicPayload = source.match(/return ok\(res, \{\s*order_code:[\s\S]*?\n  \}\);/)?.[0] || '';
  assert.ok(publicPayload, 'tracking payload must be an explicit allow-list');
  for (const field of ['customer_phone', 'client_request_id', 'created_by', 'session_id', 'table_id']) {
    assert.equal(publicPayload.includes(field), false, 'tracking must not expose ' + field);
  }
});
