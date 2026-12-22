/**
 * Smoke test chạy với backend ĐANG CHẠY (không mock).
 *   cd backend && node --test tests/smoke.test.js
 *
 * Biến môi trường:
 *   API_BASE        mặc định http://localhost:3000
 *   TABLE_TOKEN     qr_token của 1 bàn đang active
 *   OWNER_EMAIL / OWNER_PASSWORD   tài khoản OWNER
 *   STAFF_EMAIL / STAFF_PASSWORD   (tuỳ chọn) tài khoản STAFF để test phân quyền
 *   RUN_RATE_LIMIT=1  (tuỳ chọn) test khóa đăng nhập. Sẽ khóa IP của bạn ~5 phút!
 *
 * LƯU Ý: test sẽ TẠO ĐƠN THẬT trong database. Nên chạy trên DB dev/staging,
 * hoặc hủy các đơn "TEST" sau khi chạy.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const API = (process.env.API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const { TABLE_TOKEN, OWNER_EMAIL, OWNER_PASSWORD, STAFF_EMAIL, STAFF_PASSWORD } = process.env;

async function call(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  try { json = await r.json(); } catch (e) { /* không phải JSON */ }
  return { status: r.status, json };
}
const login = async (email, password) => {
  const r = await call('/api/auth/login', { method: 'POST', body: { email, password } });
  assert.equal(r.status, 200, 'đăng nhập thất bại: ' + JSON.stringify(r.json));
  const d = r.json.data; return (d.session || d).access_token;
};

// ===== SỬA CHỖ NÀY nếu body POST /api/orders của bạn khác =====
const orderBody = (variantId, extra = {}) => ({
  order_type: 'dine_in',
  qr_token: TABLE_TOKEN,
  session_id: crypto.randomUUID(),
  client_request_id: crypto.randomUUID(),
  payment_method: 'cash',
  note: 'TEST - có thể hủy',
  items: [{ variant_id: variantId, quantity: 2, note: '' }],
  ...extra
});
// ================================================================

const ctx = {};

test('1. health', async () => {
  const r = await call('/api/health');
  assert.equal(r.status, 200);
});

test('2. /api/products có variants và price_from, không có price ở cấp món', async () => {
  const r = await call('/api/products');
  assert.equal(r.status, 200);
  const list = r.json.data.items || r.json.data;
  const p = list.find((x) => x.is_available && x.variants && x.variants.length);
  assert.ok(p, 'cần ít nhất 1 món còn bán có size');
  assert.equal(p.price, undefined, 'products không được có cột price');
  assert.equal(p.price_from, Math.min(...p.variants.map((v) => Number(v.price))));
  ctx.variant = p.variants[0];
});

test('3. QR token sai bị từ chối', async () => {
  const r = await call('/api/tables/qr/' + '0'.repeat(32));
  assert.ok(r.status >= 400 && r.status < 500);
  assert.equal(r.json.success, false);
});

test('4. QR token đúng trả đúng trường, không lộ qr_token', { skip: !TABLE_TOKEN && 'thiếu TABLE_TOKEN' }, async () => {
  const r = await call('/api/tables/qr/' + TABLE_TOKEN);
  assert.equal(r.status, 200);
  assert.ok(r.json.data.table_id && r.json.data.table_name);
  assert.equal(r.json.data.qr_token, undefined);
});

test('5. Giá do server tính: unit_price/total từ client bị bỏ qua', { skip: !TABLE_TOKEN && 'thiếu TABLE_TOKEN' }, async () => {
  const body = orderBody(ctx.variant.id, { items: [{ variant_id: ctx.variant.id, quantity: 2, unit_price: 1, subtotal: 2 }], total_amount: 2 });
  const r = await call('/api/orders', { method: 'POST', body });
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.json));
  assert.equal(Number(r.json.data.total_amount), Number(ctx.variant.price) * 2);
  ctx.order = r.json.data; ctx.body = body;
});

test('6. Idempotency: gửi lại cùng client_request_id không tạo đơn mới', { skip: !TABLE_TOKEN && 'thiếu TABLE_TOKEN' }, async () => {
  const r = await call('/api/orders', { method: 'POST', body: ctx.body });
  assert.equal(r.json.data.duplicated, true);
  assert.equal(r.json.data.order_code, ctx.order.order_code);
});

test('7. Mã đơn đúng định dạng DI{YYYYMMDD}-XXXX', { skip: !TABLE_TOKEN && 'thiếu TABLE_TOKEN' }, () => {
  assert.match(ctx.order.order_code, /^DI\d{8}-[A-Z0-9]{4}$/i);
});

test('8. Mang về thiếu SĐT hợp lệ bị từ chối', async () => {
  const body = orderBody(ctx.variant.id, { order_type: 'takeaway', qr_token: undefined, customer_name: 'Test', customer_phone: '12345' });
  const r = await call('/api/orders', { method: 'POST', body });
  assert.equal(r.status, 400, JSON.stringify(r.json));
});

test('9. variant_id không tồn tại bị từ chối', { skip: !TABLE_TOKEN && 'thiếu TABLE_TOKEN' }, async () => {
  const r = await call('/api/orders', { method: 'POST', body: orderBody(crypto.randomUUID()) });
  assert.ok(r.status >= 400 && r.status < 500, 'status ' + r.status);
});

test('10. track không lộ PII', { skip: !TABLE_TOKEN && 'thiếu TABLE_TOKEN' }, async () => {
  const r = await call('/api/orders/track/' + ctx.order.order_code);
  assert.equal(r.status, 200);
  const d = r.json.data;
  for (const k of ['customer_name', 'customer_phone', 'created_by', 'session_id', 'client_request_id', 'discount', 'subtotal', 'table_id', 'id']) {
    assert.equal(d[k], undefined, 'track đang lộ trường ' + k);
  }
  assert.ok(Array.isArray(d.items) && d.items[0].variant_name);
});

test('11. API admin không token bị 401', async () => {
  for (const p of ['/api/admin/orders', '/api/admin/products', '/api/admin/staff']) {
    const r = await call(p);
    assert.equal(r.status, 401, p);
  }
});

test('12. /api/settings/public không lộ telegram', async () => {
  const r = await call('/api/settings/public');
  assert.equal(r.status, 200);
  assert.equal(JSON.stringify(r.json).toLowerCase().includes('telegram'), false);
});

test('13. State machine + hủy cần lý do (OWNER)', { skip: !OWNER_EMAIL && 'thiếu OWNER_EMAIL' }, async () => {
  const t = await login(OWNER_EMAIL, OWNER_PASSWORD);
  const id = ctx.order.order_id;
  let r = await call(`/api/admin/orders/${id}/status`, { method: 'PATCH', token: t, body: { status: 'ready' } });
  assert.ok(r.status >= 400 && r.status < 500, 'pending -> ready phải bị từ chối');
  r = await call(`/api/admin/orders/${id}/status`, { method: 'PATCH', token: t, body: { status: 'confirmed' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await call(`/api/admin/orders/${id}/cancel`, { method: 'POST', token: t, body: {} });
  assert.ok(r.status >= 400 && r.status < 500, 'hủy không lý do phải bị từ chối');
  r = await call(`/api/admin/orders/${id}/cancel`, { method: 'POST', token: t, body: { reason: 'TEST dọn dữ liệu' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await call(`/api/admin/orders/${id}/status`, { method: 'PATCH', token: t, body: { status: 'confirmed' } });
  assert.ok(r.status >= 400, 'đơn đã hủy không được đổi trạng thái nữa');
});

test('14. Đơn hủy ghi order_events', { skip: !OWNER_EMAIL && 'thiếu OWNER_EMAIL' }, async () => {
  const t = await login(OWNER_EMAIL, OWNER_PASSWORD);
  const r = await call('/api/admin/orders/' + ctx.order.order_id, { token: t });
  const o = r.json.data.order || r.json.data;
  const ev = o.events || o.order_events || [];
  assert.ok(ev.length >= 3, 'cần ≥3 sự kiện: tạo, xác nhận, hủy');
});

test('15. STAFF không vào được API OWNER', { skip: !STAFF_EMAIL && 'thiếu STAFF_EMAIL' }, async () => {
  const t = await login(STAFF_EMAIL, STAFF_PASSWORD);
  for (const [m, p] of [['GET', '/api/admin/staff'], ['GET', '/api/admin/settings'], ['POST', '/api/admin/products']]) {
    const r = await call(p, { method: m, token: t, body: m === 'POST' ? {} : undefined });
    assert.equal(r.status, 403, `${m} ${p} phải 403, nhận ${r.status}`);
  }
  const ok = await call('/api/admin/orders', { token: t });
  assert.equal(ok.status, 200);
});

test('16. Rate limit đăng nhập (5 lần sai)', { skip: process.env.RUN_RATE_LIMIT !== '1' && 'đặt RUN_RATE_LIMIT=1 để chạy' }, async () => {
  let last;
  for (let i = 0; i < 7; i++) last = await call('/api/auth/login', { method: 'POST', body: { email: 'x@x.com', password: 'sai-' + i } });
  assert.equal(last.status, 429);
});
