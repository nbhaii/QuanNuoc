import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { supabaseAdmin, createPublicClient } from '../config/supabase.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { notifyNewOrder } from '../services/telegramService.js';

const router = Router();
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
const fail = (res, status, error, message) => res.status(status).json({ success: false, error, message });
const loginLimit = rateLimit({ windowMs: 5 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false, message: { success: false, error: 'RATE_LIMIT', message: 'Bạn thử đăng nhập quá nhiều lần. Vui lòng đợi 5 phút.' } });
const orderLimit = rateLimit({ windowMs: 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });
const trackLimit = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

router.post('/auth/login', loginLimit, async (req, res) => {
  const parsed = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Email hoặc mật khẩu không hợp lệ');
  const client = createPublicClient();
  const { data, error } = await client.auth.signInWithPassword(parsed.data);
  if (error || !data.user) return fail(res, 401, 'LOGIN_FAILED', 'Email hoặc mật khẩu không đúng');
  const { data: profile, error: profileError } = await supabaseAdmin.from('profiles').select('id,full_name,role,is_active').eq('id', data.user.id).maybeSingle();
  if (profileError || !profile || !profile.is_active) {
    await client.auth.signOut();
    return fail(res, 403, 'FORBIDDEN', 'Tài khoản chưa được kích hoạt hoặc chưa có hồ sơ quản trị');
  }
  return ok(res, { session: data.session, user: { id: profile.id, full_name: profile.full_name, role: profile.role } });
});

router.post('/auth/logout', authenticate, async (_req, res) => ok(res, null));
router.get('/auth/me', authenticate, async (req, res) => {
  const { data, error } = await supabaseAdmin.from('profiles').select('id,full_name,role,is_active').eq('id', req.user.id).single();
  if (error || !data) return fail(res, 404, 'PROFILE_NOT_FOUND', 'Không tìm thấy hồ sơ');
  return ok(res, data);
});

router.get('/categories', async (_req, res) => {
  const { data, error } = await supabaseAdmin.from('categories').select('id,name,description,sort_order').eq('is_active', true).order('sort_order').order('name');
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được danh mục');
  return ok(res, data || []);
});

router.get('/products', async (_req, res) => {
  const { data, error } = await supabaseAdmin.from('products').select('id,category_id,name,description,image_url,is_available,sort_order,categories!inner(is_active),product_variants(id,name,price,sort_order,is_active)').eq('is_active', true).eq('categories.is_active', true).order('sort_order');
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được thực đơn');
  const items = (data || []).map((p) => {
    const variants = (p.product_variants || []).filter((v) => v.is_active).sort((a, b) => a.sort_order - b.sort_order).map((v) => ({ id: v.id, name: v.name, price: Number(v.price) }));
    return { id: p.id, category_id: p.category_id, name: p.name, description: p.description, image_url: p.image_url, is_available: p.is_available && variants.length > 0, variants, price_from: variants.length ? Math.min(...variants.map((v) => v.price)) : 0 };
  });
  return ok(res, items);
});

router.get('/tables/qr/:token', async (req, res) => {
  const { data, error } = await supabaseAdmin.from('dining_tables').select('id,table_name,zone').eq('qr_token', req.params.token).eq('is_active', true).maybeSingle();
  if (error) return fail(res, 500, 'DB_ERROR', 'Không kiểm tra được mã bàn');
  if (!data) return fail(res, 404, 'INVALID_QR_TOKEN', 'Mã QR không hợp lệ hoặc đã bị vô hiệu hóa');
  return ok(res, { table_id: data.id, table_name: data.table_name, zone: data.zone });
});

router.get('/settings/public', async (_req, res) => {
  const { data, error } = await supabaseAdmin.from('settings').select('key,value').in('key', ['restaurant_info','bank_info']);
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được thông tin quán');
  const settings = Object.fromEntries((data || []).map((x) => [x.key, x.value]));
  return ok(res, { restaurant_info: settings.restaurant_info || {}, bank_info: settings.bank_info || {} });
});

const orderSchema = z.object({
  client_request_id: z.string().min(8).max(100),
  order_type: z.enum(['dine_in', 'takeaway']),
  qr_token: z.string().optional(),
  customer_name: z.string().trim().max(100).optional(),
  customer_phone: z.string().trim().regex(/^0[0-9]{9}$/).optional(),
  note: z.string().max(500).optional(),
  session_id: z.string().uuid().optional(),
  payment_method: z.enum(['cash', 'bank_transfer']).default('cash'),
  items: z.array(z.object({ variant_id: z.string().uuid(), quantity: z.number().int().min(1).max(99), note: z.string().max(200).optional() })).min(1).max(50),
});

router.post('/orders', orderLimit, async (req, res) => {
  const parsed = orderSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0].message);
  const p = parsed.data;
  if (p.order_type === 'dine_in' && !p.qr_token) return fail(res, 400, 'INVALID_QR_TOKEN', 'Thiếu mã QR bàn');
  if (p.order_type === 'takeaway' && (!p.customer_name || !p.customer_phone)) return fail(res, 400, 'INVALID_CUSTOMER', 'Vui lòng nhập họ tên và số điện thoại hợp lệ');
  const { data, error } = await supabaseAdmin.rpc('create_order', {
    p_client_request_id: p.client_request_id, p_order_type: p.order_type,
    p_items: p.items.map((x) => ({ variant_id: x.variant_id, quantity: x.quantity, note: x.note || '' })),
    p_qr_token: p.qr_token || null, p_customer_name: p.customer_name || null,
    p_customer_phone: p.customer_phone || null, p_note: p.note || null,
    p_session_id: p.session_id || null, p_payment_method: p.payment_method, p_created_by: null
  });
  if (error) {
    const code = String(error.message || '').split(/[\s:]/)[0];
    const known = { INVALID_QR_TOKEN: 'Mã QR không hợp lệ', PRODUCT_UNAVAILABLE: 'Một hoặc nhiều món đã hết hoặc ngừng bán', INVALID_PHONE: 'Số điện thoại không hợp lệ', INVALID_CUSTOMER_NAME: 'Tên khách hàng không hợp lệ', INVALID_ITEMS: 'Giỏ hàng không hợp lệ', INVALID_QUANTITY: 'Số lượng không hợp lệ', NOTE_TOO_LONG: 'Ghi chú quá dài' };
    const status = known[code] ? 400 : 500;
    return fail(res, status, known[code] ? code : 'ORDER_CREATE_FAILED', known[code] || 'Không thể tạo đơn hàng');
  }
  if (!data.duplicated) notifyNewOrder(data.order_id).catch((e) => console.error('[telegram] notify order failed:', e.message));
  return ok(res, data, 201);
});

router.get('/orders/track/:code', trackLimit, async (req, res) => {
  const { data: order, error } = await supabaseAdmin.from('orders').select('id,order_code,order_type,status,total_amount,created_at,dining_tables(table_name),order_items(product_name,variant_name,quantity,subtotal),payments(method,status),order_events(new_status,created_at)').eq('order_code', req.params.code).maybeSingle();
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tra cứu được đơn hàng');
  if (!order) return fail(res, 404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng');
  const payment = (order.payments || [])[0];
  return ok(res, { order_code: order.order_code, order_type: order.order_type, table_name: order.dining_tables?.table_name || null, status: order.status, total_amount: Number(order.total_amount), created_at: order.created_at, items: (order.order_items || []).map((x) => ({ product_name: x.product_name, variant_name: x.variant_name, quantity: x.quantity, subtotal: Number(x.subtotal) })), payment: payment ? { method: payment.method, status: payment.status } : null, events: order.order_events || [] });
});

router.get('/admin/orders', authenticate, requireRole('STAFF', 'OWNER'), async (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  let query = supabaseAdmin.from('orders').select('id,order_code,order_type,status,total_amount,created_at,dining_tables(table_name),payments(id,method,status,amount)').order('created_at', { ascending: false }).limit(limit);
  if (req.query.status) query = query.eq('status', req.query.status);
  const { data, error } = await query;
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được danh sách đơn');
  return ok(res, data || []);
});

router.patch('/admin/orders/:id/status', authenticate, requireRole('STAFF', 'OWNER'), async (req, res) => {
  const parsed = z.object({ status: z.enum(['confirmed', 'preparing', 'ready', 'completed']) }).safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Trạng thái không hợp lệ');
  const { data, error } = await supabaseAdmin.rpc('change_order_status', { p_order_id: req.params.id, p_new: parsed.data.status, p_actor: req.user.id, p_note: null });
  if (error) return fail(res, 400, 'STATUS_CHANGE_FAILED', 'Không thể chuyển trạng thái đơn hàng');
  return ok(res, data);
});

router.post('/admin/orders/:id/cancel', authenticate, requireRole('STAFF', 'OWNER'), async (req, res) => {
  const parsed = z.object({ reason: z.string().trim().min(1).max(500) }).safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'CANCEL_REASON_REQUIRED', 'Vui lòng nhập lý do hủy đơn');
  const { data, error } = await supabaseAdmin.rpc('change_order_status', { p_order_id: req.params.id, p_new: 'cancelled', p_actor: req.user.id, p_note: parsed.data.reason });
  if (error) return fail(res, 400, 'CANCEL_FAILED', 'Không thể hủy đơn hàng');
  return ok(res, data);
});

export default router;