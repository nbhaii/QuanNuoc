import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('migration protects one active order per table in the database', async () => {
  const sql = await readFile(new URL('../../database/migrations/20261223_one_open_order_per_table.sql', import.meta.url), 'utf8');
  assert.match(sql, /create unique index[\s\S]+where table_id is not null and status not in \('completed',\s*'cancelled'\)/i);
  assert.match(sql, /TABLE_HAS_OPEN_ORDER/);
  assert.match(sql, /for update/i);
  assert.match(sql, /DUPLICATE_OPEN_ORDERS_EXIST/);
});
test('public tracking response is an explicit allow-list', async () => {
  const source = await readFile(new URL('../controllers/orderController.js', import.meta.url), 'utf8');
  assert.match(source, /order_code, order_type, status, total_amount, created_at/);
  assert.doesNotMatch(source, /customer_phone|client_request_id|created_by/);
});
