import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { supabaseAdmin as supabase } from '../config/supabase.js';
import { env } from '../config/env.js';
import { ok, fail } from '../utils/response.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const createSchema = z.object({
  table_name: z.string().trim().min(1).max(60),
  zone: z.string().trim().max(80).nullable().optional(),
  capacity: z.number().int().min(1).max(100).nullable().optional(),
}).strict();
const updateSchema = createSchema.partial().extend({
  is_active: z.boolean().optional(),
}).strict().refine(value => Object.keys(value).length > 0, 'EMPTY_UPDATE');

function customerUrl(token) {
  const base = String(env.CUSTOMER_BASE_URL || '').trim();
  if (!base) return null;
  return `${base}${base.includes('?') ? '&' : '?'}t=${encodeURIComponent(token)}`;
}
function dbError(res, error, message) {
  if (error?.code === '23505') return fail(res, 409, 'TABLE_NAME_EXISTS', 'Tên bàn đã được sử dụng');
  console.error('Admin table database error:', error?.message || error);
  return fail(res, 500, 'DB_ERROR', message);
}
async function audit(req, action, table, note) {
  const { error } = await supabase.from('audit_logs').insert({
    actor_id: req.user.id, action, target_id: table.id, note: note || table.table_name,
  });
  if (error) console.error('Table audit log failed:', error.message);
}
function withQrUrl(table) {
  return { ...table, customer_url: customerUrl(table.qr_token) };
}

export async function listTables(_req, res) {
  const { data, error } = await supabase.from('dining_tables')
    .select('id,table_name,zone,capacity,is_active,status,qr_token,created_at')
    .order('table_name');
  if (error) return dbError(res, error, 'Không tải được danh sách bàn');
  return ok(res, (data || []).map(withQrUrl));
}
export async function createTable(req, res) {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Tên bàn, khu vực hoặc số chỗ không hợp lệ');
  const { data, error } = await supabase.from('dining_tables').insert({
    ...parsed.data, zone: parsed.data.zone || null, capacity: parsed.data.capacity ?? null,
  }).select('id,table_name,zone,capacity,is_active,status,qr_token,created_at').single();
  if (error) return dbError(res, error, 'Không tạo được bàn');
  await audit(req, 'table.create', data, data.table_name);
  return ok(res, withQrUrl(data), 'Đã tạo bàn', 201);
}
export async function updateTable(req, res) {
  if (!UUID.test(req.params.id)) return fail(res, 400, 'INVALID_TABLE_ID', 'ID bàn không hợp lệ');
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Thông tin bàn không hợp lệ');
  const { data: current, error: currentError } = await supabase.from('dining_tables')
    .select('id,table_name,status').eq('id', req.params.id).maybeSingle();
  if (currentError) return dbError(res, currentError, 'Không kiểm tra được bàn');
  if (!current) return fail(res, 404, 'TABLE_NOT_FOUND', 'Không tìm thấy bàn');
  if (parsed.data.is_active === false && current.status !== 'empty') {
    return fail(res, 409, 'TABLE_OCCUPIED', 'Chỉ có thể ẩn bàn khi bàn đang trống');
  }
  const { data, error } = await supabase.from('dining_tables').update({
    ...parsed.data, ...(parsed.data.zone !== undefined ? { zone: parsed.data.zone || null } : {}),
  }).eq('id', req.params.id)
    .select('id,table_name,zone,capacity,is_active,status,qr_token,created_at').maybeSingle();
  if (error) return dbError(res, error, 'Không cập nhật được bàn');
  if (!data) return fail(res, 404, 'TABLE_NOT_FOUND', 'Không tìm thấy bàn');
  await audit(req, 'table.update', data, data.table_name);
  return ok(res, withQrUrl(data), 'Đã cập nhật bàn');
}
export async function resetQr(req, res) {
  if (!UUID.test(req.params.id)) return fail(res, 400, 'INVALID_TABLE_ID', 'ID bàn không hợp lệ');
  const { data: current, error: currentError } = await supabase.from('dining_tables')
    .select('id,table_name,is_active,status').eq('id', req.params.id).maybeSingle();
  if (currentError) return dbError(res, currentError, 'Không kiểm tra được bàn');
  if (!current) return fail(res, 404, 'TABLE_NOT_FOUND', 'Không tìm thấy bàn');
  if (!current.is_active) return fail(res, 409, 'TABLE_INACTIVE', 'Hãy bật bàn trước khi đổi mã QR');
  if (current.status !== 'empty') return fail(res, 409, 'TABLE_OCCUPIED', 'Chỉ nên đổi mã QR khi bàn đang trống');
  const token = randomBytes(16).toString('hex');
  const { data, error } = await supabase.from('dining_tables').update({ qr_token: token })
    .eq('id', req.params.id).select('id,table_name,zone,capacity,is_active,status,qr_token,created_at').single();
  if (error) return dbError(res, error, 'Không đổi được mã QR');
  await audit(req, 'table.qr.reset', data, 'Đã đổi mã QR; mã cũ không còn hiệu lực');
  return ok(res, withQrUrl(data), 'Đã đổi mã QR. Cần in lại và thay mã cũ tại bàn');
}
