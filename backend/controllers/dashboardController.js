import { z } from 'zod';
import { supabaseAdmin as supabase } from '../config/supabase.js';
import * as D from '../utils/dateVN.js';
import { toCsv } from '../utils/csv.js';

const fail = (res, status, error, message) =>
  res.status(status).json({ success: false, error, message });

function resolveRange(q) {
  const today = D.todayVN();
  const from = q.from || today;
  const to = q.to || from;
  if (!D.isDate(from) || !D.isDate(to) || from > to) return { error: 'Khoảng ngày không hợp lệ' };
  if (D.daysBetween(from, to) > 366) return { error: 'Tối đa 366 ngày' };
  return { from, to };
}

// GET /api/admin/dashboard/summary?from=&to=   (mặc định: hôm nay giờ VN)
export const summary = async (req, res) => {
  const r = resolveRange(req.query);
  if (r.error) return fail(res, 400, 'VALIDATION_ERROR', r.error);
  const { data, error } = await supabase.rpc('dashboard_summary', { p_from: r.from, p_to: r.to });
  if (error) return fail(res, 500, 'DB_ERROR', error.message);
  res.json({ success: true, data: { from: r.from, to: r.to, ...data }, message: 'OK' });
};

// GET /api/admin/dashboard/revenue?range=7d|4w|12m   hoặc   ?from=&to=&group=day|week|month
export const revenue = async (req, res) => {
  const today = D.todayVN();
  let from, to = today, group = 'day';

  switch (req.query.range) {
    case '7d':  from = D.addDays(today, -6); break;
    case '4w':  from = D.mondayOf(D.addDays(today, -21)); group = 'week'; break;
    case '12m': from = D.firstOfMonth(today, -11); group = 'month'; break;
    default: {
      const r = resolveRange(req.query);
      if (r.error) return fail(res, 400, 'VALIDATION_ERROR', r.error);
      from = r.from; to = r.to;
      const g = z.enum(['day', 'week', 'month']).safeParse(req.query.group || 'day');
      if (!g.success) return fail(res, 400, 'VALIDATION_ERROR', 'group không hợp lệ');
      group = g.data;
    }
  }

  const { data, error } = await supabase.rpc('revenue_series', { p_from: from, p_to: to, p_group: group });
  if (error) return fail(res, 500, 'DB_ERROR', error.message);
  res.json({ success: true, data: { from, to, group, series: data }, message: 'OK' });
};

function sendCsv(res, filename, csv) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
}

// GET /api/admin/dashboard/export/orders.csv?from=&to=
export const exportOrders = async (req, res) => {
  const r = resolveRange(req.query);
  if (r.error) return fail(res, 400, 'VALIDATION_ERROR', r.error);

  const t0 = new Date(`${r.from}T00:00:00+07:00`).toISOString();
  const t1 = new Date(`${D.addDays(r.to, 1)}T00:00:00+07:00`).toISOString();

  const rows = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await supabase
      .from('orders')
      .select('order_code, order_type, customer_name, customer_phone, status, subtotal, discount, total_amount, created_at, dining_tables(table_name), payments(method, status, paid_at)')
      .gte('created_at', t0).lt('created_at', t1)
      .order('created_at', { ascending: true }).order('id')
      .range(i, i + 999);
    if (error) return fail(res, 500, 'DB_ERROR', error.message);
    rows.push(...data);
    if (data.length < 1000) break;
  }

  const csv = toCsv([
    { label: 'Mã đơn',        value: (o) => o.order_code },
    { label: 'Loại',          value: (o) => (o.order_type === 'dine_in' ? 'Tại bàn' : 'Mang về') },
    { label: 'Bàn',           value: (o) => o.dining_tables?.table_name },
    { label: 'Khách',         value: (o) => o.customer_name },
    { label: 'SĐT',           value: (o) => o.customer_phone },
    { label: 'Trạng thái đơn',value: (o) => o.status },
    { label: 'Tạm tính',      value: (o) => o.subtotal },
    { label: 'Giảm giá',      value: (o) => o.discount },
    { label: 'Tổng tiền',     value: (o) => o.total_amount },
    { label: 'Phương thức',   value: (o) => o.payments?.[0]?.method },
    { label: 'TT thanh toán', value: (o) => o.payments?.[0]?.status },
    { label: 'Thời gian trả', value: (o) => D.vnDateTime(o.payments?.[0]?.paid_at) },
    { label: 'Thời gian tạo', value: (o) => D.vnDateTime(o.created_at) },
  ], rows);

  sendCsv(res, `orders_${r.from}_${r.to}.csv`, csv);
};

// GET /api/admin/dashboard/export/revenue.csv?from=&to=
export const exportRevenue = async (req, res) => {
  const r = resolveRange(req.query);
  if (r.error) return fail(res, 400, 'VALIDATION_ERROR', r.error);
  const { data, error } = await supabase.rpc('revenue_series', { p_from: r.from, p_to: r.to, p_group: 'day' });
  if (error) return fail(res, 500, 'DB_ERROR', error.message);

  const csv = toCsv([
    { label: 'Ngày',        value: (x) => x.bucket },
    { label: 'Doanh thu',   value: (x) => x.revenue },
    { label: 'Số đơn đã thu', value: (x) => x.paid_orders },
  ], data);
  sendCsv(res, `revenue_${r.from}_${r.to}.csv`, csv);
};
