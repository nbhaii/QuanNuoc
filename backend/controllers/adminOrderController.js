import { z } from 'zod';
import { supabaseAdmin as supabase } from '../config/supabase.js';
import { ok, fail } from '../utils/response.js';

const statuses = ['pending', 'confirmed', 'preparing', 'ready', 'completed'];
const paymentStatuses = ['unpaid', 'pending', 'paid', 'refunded', 'cancelled'];
const statusSchema = z.object({ status: z.enum(statuses) });
const cancelSchema = z.object({ reason: z.string().trim().min(3).max(500) });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function nextDate(value) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
function vnStart(value) { return `${value}T00:00:00+07:00`; }

export async function listOrders(req, res) {
  const page = Math.max(1, Math.min(10000, Number.parseInt(req.query.page, 10) || 1));
  const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 30));
  const { date_from: dateFrom, date_to: dateTo, payment_status: paymentStatus, table_id: tableId } = req.query;

  if (dateFrom && !validDateOnly(dateFrom)) return fail(res, 400, 'INVALID_DATE_FROM', 'Ngày bắt đầu không hợp lệ');
  if (dateTo && !validDateOnly(dateTo)) return fail(res, 400, 'INVALID_DATE_TO', 'Ngày kết thúc không hợp lệ');
  if (dateFrom && dateTo && dateFrom > dateTo) return fail(res, 400, 'INVALID_DATE_RANGE', 'Ngày bắt đầu không được sau ngày kết thúc');
  if (paymentStatus && !paymentStatuses.includes(paymentStatus)) return fail(res, 400, 'INVALID_PAYMENT_STATUS', 'Trạng thái thanh toán không hợp lệ');
  if (tableId && !UUID.test(tableId)) return fail(res, 400, 'INVALID_TABLE_ID', 'ID bàn không hợp lệ');

  const paymentJoin = paymentStatus ? 'payments!inner(id,method,status,amount,paid_at,confirmed_by,created_at)' : 'payments(id,method,status,amount,paid_at,confirmed_by,created_at)';
  let q = supabase.from('orders').select(`id, order_code, order_type, table_id, status, total_amount, created_at, dining_tables(table_name), order_items(quantity), ${paymentJoin}`, { count: 'exact' })
    .order('created_at', { ascending: false }).range((page - 1) * limit, page * limit - 1);
  if (statuses.includes(req.query.status) || req.query.status === 'cancelled') q = q.eq('status', req.query.status);
  if (tableId) q = q.eq('table_id', tableId);
  if (dateFrom) q = q.gte('created_at', vnStart(dateFrom));
  if (dateTo) q = q.lt('created_at', vnStart(nextDate(dateTo)));
  if (paymentStatus) q = q.eq('payments.status', paymentStatus);

  const { data, count, error } = await q;
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được danh sách đơn');
  return ok(res, { items: (data || []).map((o) => ({
    id: o.id, order_code: o.order_code, order_type: o.order_type, table_id: o.table_id,
    table_name: o.dining_tables?.table_name || null, status: o.status, total_amount: o.total_amount,
    created_at: o.created_at, cup_count: (o.order_items || []).reduce((n, i) => n + i.quantity, 0),
    payment: (o.payments || [])[0] || null,
  })), total: count || 0, page, limit });
}
export async function getOrder(req, res) {
  if (!UUID.test(req.params.id)) return fail(res, 400, 'INVALID_ORDER_ID', 'ID đơn hàng không hợp lệ');
  const { data, error } = await supabase.from('orders')
    .select('*, dining_tables(table_name, zone), order_items(*), payments(*), order_events(*)')
    .eq('id', req.params.id).maybeSingle();
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được chi tiết đơn');
  if (!data) return fail(res, 404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn');
  data.order_events = (data.order_events || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  data.payments = (data.payments || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  return ok(res, data);
}
async function changeStatus(req, res, newStatus, note = null) {
  const { data, error } = await supabase.rpc('change_order_status', { p_order_id: req.params.id, p_new: newStatus, p_actor: req.user.id, p_note: note });
  if (error) {
    const m = error.message || '';
    if (m.includes('ORDER_NOT_FOUND')) return fail(res, 404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn');
    if (m.includes('INVALID_TRANSITION')) return fail(res, 409, 'INVALID_TRANSITION', 'Không thể chuyển sang trạng thái này');
    if (m.includes('CANCEL_REASON_REQUIRED')) return fail(res, 400, 'CANCEL_REASON_REQUIRED', 'Cần nhập lý do hủy đơn');
    if (m.includes('FORBIDDEN')) return fail(res, 403, 'FORBIDDEN', 'Chỉ chủ quán được hủy đơn đang pha chế hoặc đã sẵn sàng');
    return fail(res, 500, 'DB_ERROR', 'Không cập nhật được trạng thái đơn');
  }
  return ok(res, data, 'Đã cập nhật trạng thái đơn');
}
export async function updateStatus(req, res) {
  if (!UUID.test(req.params.id)) return fail(res, 400, 'INVALID_ORDER_ID', 'ID đơn hàng không hợp lệ');
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Trạng thái không hợp lệ');
  return changeStatus(req, res, parsed.data.status);
}
export async function cancelOrder(req, res) {
  if (!UUID.test(req.params.id)) return fail(res, 400, 'INVALID_ORDER_ID', 'ID đơn hàng không hợp lệ');
  const parsed = cancelSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Vui lòng nhập lý do hủy (ít nhất 3 ký tự)');
  return changeStatus(req, res, 'cancelled', parsed.data.reason);
}
