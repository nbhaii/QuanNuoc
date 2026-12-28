import test from 'node:test';
import assert from 'node:assert/strict';
import { orderSchema } from '../validators/orderSchemas.js';

const base = {
  order_type: 'dine_in',
  qr_token: 'a'.repeat(32),
  client_request_id: 'request-123',
  items: [{ variant_id: '123e4567-e89b-12d3-a456-426614174000', quantity: 1 }],
};

test('customization fields default to full sugar/ice and no toppings', () => {
  const parsed = orderSchema.parse(base);
  assert.equal(parsed.items[0].sugar_level, '100');
  assert.equal(parsed.items[0].ice_level, '100');
  assert.deepEqual(parsed.items[0].toppings, []);
});

test('accepts supported sugar and ice levels with topping quantities', () => {
  const parsed = orderSchema.safeParse({
    ...base,
    items: [{ ...base.items[0], sugar_level: '50', ice_level: '25',
      toppings: [{ topping_id: '123e4567-e89b-12d3-a456-426614174001', qty: 2 }] }],
  });
  assert.equal(parsed.success, true);
});

test('rejects unsupported levels, invalid topping quantities, and client-supplied prices', () => {
  assert.equal(orderSchema.safeParse({ ...base, items: [{ ...base.items[0], sugar_level: '30' }] }).success, false);
  assert.equal(orderSchema.safeParse({ ...base, items: [{ ...base.items[0], toppings: [{ topping_id: '123e4567-e89b-12d3-a456-426614174001', qty: 6 }] }] }).success, false);
  assert.equal(orderSchema.safeParse({ ...base, items: [{ ...base.items[0], price: 1 }] }).success, false);
});
