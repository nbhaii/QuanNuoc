import { z } from 'zod';
import { supabaseAdmin as db, createPublicClient } from '../config/supabase.js';
import { notifyNewOrder } from '../services/telegramService.js';
import { ok, fail } from '../utils/response.js';

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});
const orderSchema = z.object({
  client_request_id: z.string().min(8).max(100),
  order_type: z.enum(['dine_in', 'takeaway']),
  qr_token: z.string().optional(),
  customer_name: z.string().trim().max(100).optional(),
  customer_phone: z.string().trim().optional(),
  note: z.string().max(500).optional(),
  session_id: z.string().uuid().optional(),
  payment_method: z.enum(['cash', 'bank_transfer']).default('cash'),
  items: z.array(z.object({
    variant_id: z.string().uuid(),
    quantity: z.number().int().min(1).max(99),
    note: z.string().max(200).optional(),
  })).min(1).max(50),
});

const dbError = (res, error, fallback = 'Lỗi cơ sở dữ liệu') => {
  const message = error?.message || '';
  const known = [
    'INVALID_REQUEST_ID', 'INVALID_ITEMS', 'NOTE_TOO_LONG', 'INVALID_QR_TOKEN',
    'INVALID_CUSTOMER_NAME', 'INVALID_PHONE', 'INVALID_ORDER_TYPE',
    'INVALID_QUANTITY', 'PRODUCT_UNAVAILABLE', 'INVALID_TOTAL', 'ORDER_NOT_FOUND',
    'INVALID_TRANSITION', 'CANCEL_REASON_REQUIRED', 'FORBIDDEN', 'LAST_OWNER',
  ];
  const code = known.find((x) => message.includes(x));
  if (code) {
    const status = code === 'PRODUCT_UNAVAILABLE' || code === 'INVALID_TRANSITION' ? 409
      : code === 'ORDER_NOT_FOUND' ? 404 : code === 'FORBIDDEN' ? 403 : 400;
    const message = code === 'PRODUCT_UNAVAILABLE'
      ? (error.details || 'Một món không còn bán, vui lòng tải lại thực đơn')
      : code === 'ORDER_NOT_FOUND' ? 'Không tìm thấy đơn hàng'
      : code === 'INVALID_TRANSITION' ? 'Không thể chuyển đơn sang trạng thái này'
      : code === 'FORBIDDEN' ? 'Bạn không có quyền thực hiện thao tác này'
      : code === 'CANCEL_REASON_REQUIRED' ? 'Vui lòng nhập lý do hủy đơn'
      : 'Thông tin đơn hàng không hợp lệ';
    return fail(res, status, code, message);
  }
  console.error('Supabase API error:', message);
  return fail(res, 500, 'DB_ERROR', fallback);
};

export const login = async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Email hoặc mật khẩu không hợp lệ');
  const client = createPublicClient();
  const { data, error } = await client.auth.signInWithPassword(parsed.data);
  if (error || !data.session) return fail(res, 401, 'LOGIN_FAILED', 'Email hoặc mật khẩu không đúng');
  const { data: profile, error: profileError } = await db.from('profiles')
    .select('id, full_name, role, is_active').eq('id', data.user.id).maybeSingle();
  if (profileError || !profile?.is_active) {
    await client.auth.signOut();
    return fail(res, 403, 'ACCOUNT_DISABLED', 'Tài khoản chưa được kích hoạt hoặc đã bị khóa');
  }
  return ok(res, { session: data.session, user: profile }, 'Đăng nhập thành công');
};

export const me = async (req, res) => {
  const { data, error } = await db.from('profiles')
    .select('id, full_name, phone, role, is_active').eq('id', req.user.id).single();
  if (error || !data) return fail(res, 404, 'PROFILE_NOT_FOUND', 'Không tìm thấy hồ sơ');
  return ok(res, data);
};

export const categories = async (_req, res) => {
  const { data, error } = await db.from('categories')
    .select('id, name, description, sort_order').eq('is_active', true).order('sort_order');
  if (error) return dbError(res, error);
  return ok(res, data || []);
};

export const products = async (_req, res) => {
  const { data, error } = await db.from('products')
    .select('id, category_id, name, description, image_url, is_available, sort_order, product_variants(id, name, price, sort_order)')
    .eq('is_active', true).eq('product_variants.is_active', true).order('sort_order');
  if (error) return dbError(res, error);
  const items = (data || []).map((p) => {
    const variants = (p.product_variants || []).sort((a, b) => a.sort_order - b.sort_order);
    return { ...p, variants, price_from: variants.length ? Math.min(...variants.map(v => Number(v.price))) : 0 };
  });
  return ok(res, items);
};

export const tableByQr = async (req, res) => {
  const { data, error } = await db.from('dining_tables')
    .select('id, table_name, zone, capacity').eq('qr_token', req.params.token)
    .eq('is_active', true).maybeSingle();
  if (error) return dbError(res, error);
  if (!data) return fail(res, 404, 'INVALID_QR_TOKEN', 'Mã QR không hợp lệ hoặc đã bị vô hiệu hóa');
  return ok(res, { table_id: data.id, table_name: data.table_name, zone: data.zone, capacity: data.capacity });
};

export const publicSettings = async (_req, res) => {
  const { data, error } = await db.from('settings').select('key, value')
    .in('key', ['restaurant_info', 'bank_info']);
  if (error) return dbError(res, error);
  const settings = Object.fromEntries((data || []).map(x => [x.key, x.value]));
  return ok(res, { restaurant_info: settings.restaurant_info || {}, bank_info: settings.bank_info || {} });
};

export const createOrder = async (req, res) => {
  const parsed = orderSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Dữ liệu đơn không hợp lệ');
  const p = parsed.data;
  if (p.order_type === 'dine_in' && !p.qr_token) return fail(res, 400, 'INVALID_QR_TOKEN', 'Thiếu mã QR bàn');
  if (p.order_type === 'takeaway' && (!p.customer_name || !/^0\d{9}$/.test(p.customer_phone || '')))
    return fail(res, 400, 'INVALID_CUSTOMER', 'Vui lòng nhập tên và số điện thoại 10 số hợp lệ');

  const { data, error } = await db.rpc('create_order', {
    p_client_request_id: p.client_request_id,
    p_order_type: p.order_type,
    p_items: p.items,
    p_qr_token: p.qr_token || null,
    p_customer_name: p.customer_name || null,
    p_customer_phone: p.customer_phone || null,
    p_note: p.note || null,
    p_session_id: p.session_id || null,
    p_payment_method: p.payment_method,
    p_created_by: null,
  });
  if (error) return dbError(res, error, 'Không thể tạo đơn hàng');
  if (!data.duplicated) {
    void notifyNewOrder(data.order_id).catch(e => console.error('[telegram] notify order failed:', e.message));
  }
  return ok(res, data, data.duplicated ? 'Đơn đã được tiếp nhận trước đó' : 'Đặt món thành công', data.duplicated ? 200 : 201);
};

export const trackOrder = async (req, res) => {
  const { data: order, error } = await db.from('orders')
    .select('id, order_code, order_type, status, total_amount, created_at, dining_tables(table_name), order_items(product_name, variant_name, quantity, subtotal), payments(method, status)')
    .eq('order_code', req.params.code).maybeSingle();
  if (error) return dbError(res, error);
  if (!order) return fail(res, 404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng');
  const [{ data: events, error: eventError }] = await Promise.all([
    db.from('order_events').select('new_status, created_at').eq('order_id', order.id).order('created_at', { ascending: true }),
  ]);
  if (eventError) return dbError(res, eventError);
  const payment = order.payments?.[0];
  return ok(res, {
    order_code: order.order_code, order_type: order.order_type, status: order.status,
    total_amount: order.total_amount, table_name: order.dining_tables?.table_name || null,
    items: order.order_items || [], payment: payment ? { method: payment.method, status: payment.status } : null,
    events: events || [],
  });
};

export const adminOrders = async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  let query = db.from('orders')
    .select('id, order_code, order_type, status, customer_name, customer_phone, total_amount, created_at, dining_tables(table_name), payments(method, status)', { count: 'exact' })
    .order('created_at', { ascending: false }).range((page - 1) * limit, page * limit - 1);
  if (req.query.status) query = query.eq('status', req.query.status);
  if (req.query.q) query = query.ilike('order_code', '%' + String(req.query.q).slice(0, 50) + '%');
  const { data, error, count } = await query;
  if (error) return dbError(res, error);
  return ok(res, { items: data || [], page, limit, total: count || 0 });
};

export const adminOrderDetail = async (req, res) => {
  const { data, error } = await db.from('orders')
    .select('*, dining_tables(table_name, zone), order_items(*), payments(*), order_events(*)')
    .eq('id', req.params.id).maybeSingle();
  if (error) return dbError(res, error);
  if (!data) return fail(res, 404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng');
  return ok(res, data);
};

export const updateOrderStatus = async (req, res) => {
  const parsed = z.object({ status: z.enum(['confirmed', 'preparing', 'ready', 'completed']) }).safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Trạng thái không hợp lệ');
  const { data, error } = await db.rpc('change_order_status', {
    p_order_id: req.params.id, p_new: parsed.data.status, p_actor: req.user.id, p_note: null,
  });
  if (error) return dbError(res, error, 'Không thể cập nhật trạng thái đơn');
  return ok(res, data, 'Đã cập nhật trạng thái');
};

export const cancelOrder = async (req, res) => {
  const parsed = z.object({ reason: z.string().trim().min(1).max(500) }).safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'CANCEL_REASON_REQUIRED', 'Vui lòng nhập lý do hủy đơn');
  const { data, error } = await db.rpc('change_order_status', {
    p_order_id: req.params.id, p_new: 'cancelled', p_actor: req.user.id, p_note: parsed.data.reason,
  });
  if (error) return dbError(res, error, 'Không thể hủy đơn');
  return ok(res, data, 'Đã hủy đơn');
};
