import { supabaseAdmin as supabase } from '../config/supabase.js';
import { buildReceiptHtml } from '../services/receiptService.js';

const fail = (res, status, error, message) =>
  res.status(status).json({ success: false, error, message });

// GET /api/admin/orders/:id/receipt?copy=N  -> HTML 80mm
export const receipt = async (req, res) => {
  const { data: o } = await supabase
    .from('orders')
    .select(`*, dining_tables(table_name),
             order_items(product_name, variant_name, quantity, unit_price, customization_total, subtotal, note, customizations),
             payments(method, status)`)
    .eq('id', req.params.id).single();
  if (!o) return fail(res, 404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn');

  const { data: setting } = await supabase
    .from('settings').select('value').eq('key', 'restaurant_info').maybeSingle();

  const copy = Math.min(999, Math.max(1, parseInt(req.query.copy) || o.print_count || 1));
  res.type('html').send(buildReceiptHtml(o, setting?.value || {}, copy));
};

// POST /api/admin/orders/:id/print-bill  -> ghi bill_prints, trả copy_number
export const printBill = async (req, res) => {
  const { data, error } = await supabase.rpc('record_bill_print', {
    p_order_id: req.params.id, p_actor: req.user.id,
  });
  if (error) {
    if ((error.message || '').includes('ORDER_NOT_FOUND')) return fail(res, 404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn');
    return fail(res, 500, 'DB_ERROR', error.message);
  }
  res.json({ success: true, data, message: `Đã ghi nhận in bill lần ${data.copy_number}` });
};
