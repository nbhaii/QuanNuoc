import test from 'node:test';
import assert from 'node:assert/strict';
import {
  categoryCreateSchema, categoryUpdateSchema, productCreateSchema,
  productUpdateSchema, variantUpdateSchema,
} from '../validators/menuSchemas.js';

test('category schema trims names and rejects blank names', () => {
  assert.equal(categoryCreateSchema.safeParse({ name: '  Trà sữa  ' }).data.name, 'Trà sữa');
  assert.equal(categoryCreateSchema.safeParse({ name: '   ' }).success, false);
  assert.equal(categoryUpdateSchema.safeParse({}).success, false);
  assert.equal(categoryUpdateSchema.safeParse({ is_active: false }).success, true);
});

test('product creation requires at least one valid positive-price variant', () => {
  const base = { name: 'Trà đào', variants: [{ name: 'M', price: 30000 }] };
  assert.equal(productCreateSchema.safeParse(base).success, true);
  assert.equal(productCreateSchema.safeParse({ ...base, variants: [] }).success, false);
  assert.equal(productCreateSchema.safeParse({ ...base, variants: [{ name: 'M', price: 0 }] }).success, false);
});

test('product creation rejects duplicate variant names and unknown client fields', () => {
  const base = { name: 'Cà phê', variants: [{ name: 'M', price: 20000 }, { name: 'm', price: 25000 }] };
  assert.equal(productCreateSchema.safeParse(base).success, false);
  assert.equal(productCreateSchema.safeParse({ name: 'Cà phê', variants: [{ name: 'M', price: 20000 }], price: 1000 }).success, false);
});

test('product update accepts only explicit editable fields', () => {
  assert.equal(productUpdateSchema.safeParse({ is_available: false }).success, true);
  assert.equal(productUpdateSchema.safeParse({ id: 'client-controlled-id' }).success, false);
});

test('variant update can change availability without deleting the historical variant', () => {
  assert.equal(variantUpdateSchema.safeParse({ is_active: false }).success, true);
  assert.equal(variantUpdateSchema.safeParse({ price: -1 }).success, false);
});

test('admin menu routes enforce authentication and OWNER role before handlers', async () => {
  const { readFile } = await import('node:fs/promises');
  const routes = await readFile(new URL('../routes/adminMenuRoutes.js', import.meta.url), 'utf8');
  assert.match(routes, /router\.use\(authenticate, requireRole\('OWNER'\)\)/);
  assert.match(routes, /router\.post\('\/products'/);
});
