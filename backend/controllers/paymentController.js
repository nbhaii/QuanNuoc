import { z } from 'zod';
import { supabaseAdmin as supabase } from '../config/supabase.js';

const ok = (res, data, message = 'OK', status = 200) =>
  res.status(status).json({ success: true, data, message });
const fail = (res, status, error, message) =>
  res.status(status).json({ success: false, error, message });

const methodSchema = z.object({ method: z.enum(['cash', 'bank_transfer']) });

// POST /api/admin/orders/:id/payments
// Đặt/đổi phương thức thanh toán. Số tiền luôn lấy từ orders.total_amount (không nhận từ client).
export const setMethod = async (req, res) => {
  const p = methodSchema.safeParse(req.body);
  if (!p.success) return fail(res, 400, 'VALIDATION_ERROR', 'Phương thức thanh toán không hợp lệ');

  const { data: order } = await supabase
    .from('orders').select('id, status, total_amount').eq('id', req.params.id).single();
  if (!order) return fail(res, 404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn');
  if (order.status === 'cancelled') return fail(res, 409, 'ORDER_CANCELLED', 'Đơn đã hủy');

  const { data: existing } = await supabase
    .from('payments').select('*').eq('order_id', order.id)
    .order('created_at', { ascending: false }).limit(1);
  const cur = existing?.[0];
  const status = p.data.method === 'cash' ? 'unpaid' : 'pending';

  if (cur) {
    if (cur.status === 'paid') return fail(res, 409, 'ALREADY_PAID', 'Đơn đã thanh toán, không đổi được phương thức');
    if (!['unpaid', 'pending'].includes(cur.status))
      return fail(res, 409, 'PAYMENT_NOT_EDITABLE', `Thanh toán đang ở trạng thái ${cur.status}`);
    const { data, error } = await supabase
      .from('payments').update({ method: p.data.method, status })
      .eq('id', cur.id).in('status', ['unpaid', 'pending']).select().single();
    if (error) return fail(res, 500, 'DB_ERROR', error.message);
    return ok(res, data, 'Đã đổi phương thức thanh toán');
  }

  const { data, error } = await supabase
    .from('payments')
    .insert({ order_id: order.id, method: p.data.method, amount: order.total_amount, status })
    .select().single();
  if (error) return fail(res, 500, 'DB_ERROR', error.message);
  ok(res, data, 'Đã tạo thanh toán', 201);
};

// PATCH /api/admin/payments/:id/confirm
export const confirm = async (req, res) => {
  const { data, error } = await supabase.rpc('confirm_payment', {
    p_payment_id: req.params.id,
    p_actor: req.user.id,
  });
  if (error) {
    const m = error.message || '';
    if (m.includes('PAYMENT_NOT_FOUND')) return fail(res, 404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy thanh toán');
    if (m.includes('OVERPAYMENT')) return fail(res, 409, 'OVERPAYMENT', 'Số tiền thu vượt tổng đơn');
    if (m.includes('FORBIDDEN')) return fail(res, 403, 'FORBIDDEN', 'Không có quyền');
    if (m.includes('ORDER_CANCELLED')) return fail(res, 409, 'ORDER_CANCELLED', 'Đơn đã hủy, không thể thu tiền');
    if (m.includes('PAYMENT_NOT_CONFIRMABLE')) return fail(res, 409, 'PAYMENT_NOT_CONFIRMABLE', 'Thanh toán này đã xác nhận hoặc không thể xác nhận');
    return fail(res, 500, 'DB_ERROR', m);
  }
  ok(res, data, 'Đã xác nhận thanh toán');
};
