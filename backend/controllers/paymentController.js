import { z } from 'zod';
import { supabaseAdmin as supabase } from '../config/supabase.js';

const ok = (res, data, message = 'OK', status = 200) =>
  res.status(status).json({ success: true, data, message });
const fail = (res, status, error, message) =>
  res.status(status).json({ success: false, error, message });

const methodSchema = z.object({ method: z.enum(['cash', 'bank_transfer']) });
const paymentIdSchema = z.string().uuid();

// Kept for a later dedicated RPC: direct payment writes are not exposed as a route.
export const setMethod = async (req, res) => {
  const p = methodSchema.safeParse(req.body);
  if (!p.success) return fail(res, 400, 'VALIDATION_ERROR', 'Phương thức thanh toán không hợp lệ');
  return fail(res, 501, 'NOT_IMPLEMENTED', 'Thay đổi phương thức thanh toán chưa được mở trong API');
};

// PATCH /api/admin/payments/:id/confirm
export const confirm = async (req, res) => {
  const parsedId = paymentIdSchema.safeParse(req.params.id);
  if (!parsedId.success) return fail(res, 400, 'VALIDATION_ERROR', 'Mã thanh toán không hợp lệ');

  const { data: current, error: lookupError } = await supabase
    .from('payments')
    .select('id, order_id, method, amount, status, confirmed_by, paid_at')
    .eq('id', parsedId.data)
    .maybeSingle();

  if (lookupError) return fail(res, 500, 'DB_ERROR', 'Không kiểm tra được khoản thanh toán');
  if (!current) return fail(res, 404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy thanh toán');

  // A repeated click is safe and does not create a second confirmation.
  if (current.status === 'paid') {
    return ok(res, { ...current, duplicated: true }, 'Khoản thanh toán đã được xác nhận trước đó');
  }

  const { data, error } = await supabase.rpc('confirm_payment', {
    p_payment_id: parsedId.data,
    p_actor: req.user.id,
  });

  if (error) {
    const m = error.message || '';
    if (m.includes('PAYMENT_NOT_FOUND')) return fail(res, 404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy thanh toán');
    if (m.includes('OVERPAYMENT')) return fail(res, 409, 'OVERPAYMENT', 'Số tiền thu vượt tổng đơn');
    if (m.includes('FORBIDDEN')) return fail(res, 403, 'FORBIDDEN', 'Không có quyền xác nhận thanh toán');
    if (m.includes('ORDER_CANCELLED')) return fail(res, 409, 'ORDER_CANCELLED', 'Đơn đã hủy, không thể thu tiền');
    if (m.includes('PAYMENT_NOT_CONFIRMABLE')) return fail(res, 409, 'PAYMENT_NOT_CONFIRMABLE', 'Thanh toán đã được xác nhận hoặc không thể xác nhận');
    console.error('[payments] confirm_payment failed:', m);
    return fail(res, 500, 'PAYMENT_CONFIRM_FAILED', 'Không thể xác nhận thanh toán lúc này');
  }

  return ok(res, {
    id: data.id,
    order_id: data.order_id,
    method: data.method,
    amount: data.amount,
    status: data.status,
    confirmed_by: data.confirmed_by,
    paid_at: data.paid_at,
    duplicated: false,
  }, 'Đã xác nhận đã nhận tiền');
};
