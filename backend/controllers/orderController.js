import { z } from 'zod';
import { supabaseAdmin as supabase } from '../config/supabase.js';
import { notifyNewOrder } from '../services/telegramService.js';
import { ok, fail } from '../utils/response.js';

const orderSchema = z.object({
  order_type: z.literal('dine_in'),
  qr_token: z.string().regex(/^[a-f0-9]{32}$/i),
  client_request_id: z.string().min(8).max(100),
  session_id: z.string().uuid().optional(),
  payment_method: z.enum(['cash', 'bank_transfer']).default('cash'),
  note: z.string().max(500).optional().default(''),
  items: z.array(z.object({ variant_id: z.string().uuid(), quantity: z.number().int().min(1).max(99), note: z.string().max(200).optional().default(''), sugar_level: z.enum(['0','25','50','75','100']).optional().default('100'), ice_level: z.enum(['0','25','50','75','100']).optional().default('100'), toppings: z.array(z.object({ topping_id: z.string().uuid(), qty: z.number().int().min(1).max(5) }).strict()).max(10).optional().default([]) }).strict()).min(1).max(50),
});
function mapOrderError(message = '') {
  if (message.includes('INVALID_QR_TOKEN')) return [404, 'TABLE_NOT_FOUND', 'Mã QR không hợp lệ hoặc bàn đã ngừng hoạt động'];
  if (message.includes('TABLE_HAS_OPEN_ORDER') || message.includes('uq_orders_one_open_per_table')) return [409, 'TABLE_HAS_OPEN_ORDER', 'Bàn đang có đơn chưa hoàn tất. Vui lòng chờ nhân viên xử lý đơn hiện tại.'];
  if (['INVALID_SUGAR_LEVEL','INVALID_ICE_LEVEL','INVALID_TOPPINGS','INVALID_TOPPING_QUANTITY'].some((x) => message.includes(x))) return [400, 'INVALID_CUSTOMIZATION', 'Tùy chọn đường, đá hoặc topping không còn hợp lệ. Vui lòng tải lại thực đơn.'];\n  if (message.includes('PRODUCT_UNAVAILABLE')) return [409, 'PRODUCT_UNAVAILABLE', 'Có món vừa hết hoặc đã thay đổi. Vui lòng tải lại thực đơn.'];
  if (['INVALID_ITEMS', 'INVALID_QUANTITY', 'INVALID_REQUEST_ID', 'INVALID_ORDER_TYPE'].some((x) => message.includes(x))) return [400, 'VALIDATION_ERROR', 'Thông tin đơn hàng không hợp lệ'];
  if (message.includes('NOTE_TOO_LONG')) return [400, 'VALIDATION_ERROR', 'Ghi chú quá dài'];
  return [500, 'ORDER_CREATE_FAILED', 'Không thể tạo đơn lúc này. Vui lòng thử lại.'];
}
export async function createOrder(req, res) {
  const parsed = orderSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Dữ liệu đơn hàng không hợp lệ');
  const p = parsed.data;
  const { data, error } = await supabase.rpc('create_order', {
    p_client_request_id: p.client_request_id, p_order_type: 'dine_in', p_items: p.items,
    p_qr_token: p.qr_token, p_customer_name: null, p_customer_phone: null, p_note: p.note,
    p_session_id: p.session_id || null, p_payment_method: p.payment_method, p_created_by: null,
  });
  if (error) {
    const [status, code, message] = mapOrderError(error.message);
    if (status === 500) console.error('[orders] create_order failed:', error.message);
    return fail(res, status, code, message);
  }
  if (!data?.order_id || !data?.order_code) return fail(res, 500, 'ORDER_CREATE_FAILED', 'Máy chủ không nhận được kết quả tạo đơn');
  if (!data.duplicated) void notifyNewOrder(data.order_id).catch((e) => console.error('[telegram] order notification failed:', e.message));
  return ok(res, data, data.duplicated ? 'Đơn hàng đã được tiếp nhận trước đó' : 'Đặt món thành công', data.duplicated ? 200 : 201);
}
export async function trackOrder(req, res) {
  const code = String(req.params.order_code || '').trim();
  if (!/^DI\d{8}-[A-Z0-9]{4}$/i.test(code)) return fail(res, 404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng');
  const { data: order, error } = await supabase.from('orders')
    .select('id, order_code, order_type, status, total_amount, created_at, dining_tables(table_name), order_items(product_name, variant_name, quantity, subtotal, customizations), order_events(new_status, created_at), payments(method, status)')
    .eq('order_code', code).maybeSingle();
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được trạng thái đơn');
  if (!order) return fail(res, 404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng');
  const payment = (order.payments || [])[0] || { method: 'cash', status: 'unpaid' };
  return ok(res, {
    order_code: order.order_code, order_type: order.order_type, table_name: order.dining_tables?.table_name || null,
    status: order.status, total_amount: order.total_amount, created_at: order.created_at,
    payment: { method: payment.method, status: payment.status },
    items: (order.order_items || []).map((i) => ({ product_name: i.product_name, variant_name: i.variant_name, quantity: i.quantity, subtotal: i.subtotal, customizations: i.customizations || {} })),
    events: (order.order_events || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
  });
}
