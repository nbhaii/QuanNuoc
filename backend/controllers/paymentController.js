import { z } from 'zod';
import { supabaseAdmin as supabase } from '../config/supabase.js';
import { ok, fail } from '../utils/response.js';

const orderIdSchema = z.string().uuid();
const paymentIdSchema = z.string().uuid();
const methodSchema = z.object({ method: z.enum(['cash', 'bank_transfer']) }).strict();

async function writeAudit(actorId, action, targetId, note) {
  const { error } = await supabase.from('audit_logs').insert({
    actor_id: actorId, action, target_id: targetId, note,
  });
  if (error) console.error('Payment audit log failed:', error.message);
}

// POST /api/admin/orders/:id/payments
// Đổi phương thức của khoản thanh toán hiện có. Không nhận amount từ client.
export const setMethod = async (req, res) => {
  if (!orderIdSchema.safeParse(req.params.id).success) {
    return fail(res, 400, 'INVALID_ORDER_ID', 'ID đơn hàng không hợp lệ');
  }
  const parsed = methodSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'VALIDATION_ERROR', 'Phương thức thanh toán không hợp lệ');
  }

  const { data: order, error: orderError } = await supabase
    .from('orders').select('id,status,total_amount').eq('id', req.params.id).maybeSingle();
  if (orderError) {
    console.error('Load order for payment failed:', orderError.message);
    return fail(res, 500, 'DB_ERROR', 'Không kiểm tra được đơn hàng');
  }
  if (!order) return fail(res, 404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn');
  if (order.status === 'cancelled') return fail(res, 409, 'ORDER_CANCELLED', 'Đơn đã hủy');

  const { data: rows, error: paymentError } = await supabase
    .from('payments').select('id,status,method,amount')
    .eq('order_id', order.id).order('created_at', { ascending: false }).limit(2);
  if (paymentError) {
    console.error('Load payment failed:', paymentError.message);
    return fail(res, 500, 'DB_ERROR', 'Không tải được thông tin thanh toán');
  }
  if (!rows?.length) return fail(res, 409, 'PAYMENT_MISSING', 'Đơn chưa có bản ghi thanh toán');
  if (rows.length > 1) return fail(res, 409, 'MULTIPLE_PAYMENTS', 'Đơn có nhiều khoản thanh toán; cần chủ quán kiểm tra trước khi đổi phương thức');

  const current = rows[0];
  if (current.status === 'paid') {
    return fail(res, 409, 'ALREADY_PAID', 'Đơn đã thanh toán, không đổi được phương thức');
  }
  if (!['unpaid', 'pending'].includes(current.status)) {
    return fail(res, 409, 'PAYMENT_NOT_EDITABLE', 'Trạng thái thanh toán hiện tại không cho phép đổi phương thức');
  }

  const nextStatus = parsed.data.method === 'cash' ? 'unpaid' : 'pending';
  const { data, error } = await supabase.from('payments')
    .update({ method: parsed.data.method, status: nextStatus })
    .eq('id', current.id).in('status', ['unpaid', 'pending'])
    .select('id,order_id,method,status,amount,paid_at,confirmed_by,created_at').maybeSingle();
  if (error) {
    console.error('Update payment method failed:', error.message);
    return fail(res, 500, 'DB_ERROR', 'Không cập nhật được phương thức thanh toán');
  }
  if (!data) return fail(res, 409, 'PAYMENT_CHANGED', 'Thanh toán vừa được thay đổi ở nơi khác. Hãy tải lại đơn hàng');

  await writeAudit(req.user.id, 'payment.method.update', data.id, parsed.data.method);
  return ok(res, data, 'Đã đổi phương thức thanh toán');
};

// PATCH /api/admin/payments/:id/confirm
// RPC khóa đơn + khoản thanh toán và ghi confirmed_by/paid_at trong cùng transaction.
export const confirm = async (req, res) => {
  if (!paymentIdSchema.safeParse(req.params.id).success) {
    return fail(res, 400, 'INVALID_PAYMENT_ID', 'ID thanh toán không hợp lệ');
  }
  const { data, error } = await supabase.rpc('confirm_payment', {
    p_payment_id: req.params.id,
    p_actor: req.user.id,
  });
  if (error) {
    const message = error.message || '';
    if (message.includes('PAYMENT_NOT_FOUND')) return fail(res, 404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy thanh toán');
    if (message.includes('OVERPAYMENT')) return fail(res, 409, 'OVERPAYMENT', 'Số tiền thu vượt tổng đơn');
    if (message.includes('FORBIDDEN')) return fail(res, 403, 'FORBIDDEN', 'Tài khoản không có quyền xác nhận');
    if (message.includes('ORDER_CANCELLED')) return fail(res, 409, 'ORDER_CANCELLED', 'Đơn đã hủy, không thể thu tiền');
    if (message.includes('PAYMENT_NOT_CONFIRMABLE')) return fail(res, 409, 'PAYMENT_NOT_CONFIRMABLE', 'Khoản thanh toán đã xác nhận hoặc không thể xác nhận');
    console.error('Confirm payment failed:', message);
    return fail(res, 500, 'DB_ERROR', 'Không xác nhận được thanh toán');
  }

  await writeAudit(req.user.id, 'payment.confirm', data.id, `Đã xác nhận ${data.amount} VNĐ`);
  return ok(res, data, 'Đã xác nhận thanh toán');
};
