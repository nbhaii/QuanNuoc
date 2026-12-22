import { z } from 'zod';
import { supabaseAdmin as supabase } from '../config/supabase.js';
import * as tg from '../services/telegramService.js';

const ok = (res, data, message = 'OK') => res.json({ success: true, data, message });
const fail = (res, status, error, message) =>
  res.status(status).json({ success: false, error, message });

const recipientSchema = z.object({
  chat_id: z.string().trim().regex(/^-?\d+$/, 'chat_id phải là số'),
  name: z.string().trim().min(1).max(100),
});
const patchSchema = z
  .object({ name: z.string().trim().min(1).max(100), is_active: z.boolean() })
  .partial();
const testSchema = z.object({ chat_id: z.string().trim().regex(/^-?\d+$/, 'chat_id phải là số').optional() });

export const listRecipients = async (req, res) => {
  const { data, error } = await supabase
    .from('telegram_recipients').select('*').order('created_at');
  if (error) return fail(res, 500, 'DB_ERROR', error.message);
  ok(res, data);
};

export const addRecipient = async (req, res) => {
  const p = recipientSchema.safeParse(req.body);
  if (!p.success) return fail(res, 400, 'VALIDATION_ERROR', p.error.issues[0].message);
  const { data, error } = await supabase
    .from('telegram_recipients').insert({ ...p.data, is_active: true }).select().single();
  if (error)
    return fail(res, error.code === '23505' ? 409 : 500,
      error.code === '23505' ? 'DUPLICATE_CHAT_ID' : 'DB_ERROR',
      error.code === '23505' ? 'chat_id này đã tồn tại' : error.message);
  ok(res, data, 'Đã thêm người nhận');
};

export const updateRecipient = async (req, res) => {
  const p = patchSchema.safeParse(req.body);
  if (!p.success || !Object.keys(p.data).length)
    return fail(res, 400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ');
  const { data, error } = await supabase
    .from('telegram_recipients').update(p.data).eq('id', req.params.id).select().single();
  if (error) return fail(res, 500, 'DB_ERROR', error.message);
  ok(res, data, 'Đã cập nhật');
};

export const deleteRecipient = async (req, res) => {
  const { error } = await supabase.from('telegram_recipients').delete().eq('id', req.params.id);
  if (error) return fail(res, 500, 'DB_ERROR', error.message);
  ok(res, null, 'Đã xóa');
};

export const sendTest = async (req, res) => {
  const parsed = testSchema.safeParse(req.body || {});
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0].message);
  try {
    const chatId = parsed.data.chat_id || null;
    const results = await tg.sendTest(chatId);
    const allOk = results.every((r) => r.ok);
    ok(res, results, allOk ? 'Gửi thử thành công' : 'Một số người nhận bị lỗi');
  } catch (e) {
    fail(res, 400, 'TELEGRAM_TEST_FAILED', e.message);
  }
};

export const listLogs = async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, parseInt(req.query.limit) || 20);
  let q = supabase
    .from('telegram_logs')
    .select('*, orders(order_code)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * limit, page * limit - 1);
  if (['pending', 'sent', 'failed'].includes(req.query.status)) q = q.eq('status', req.query.status);
  const { data, count, error } = await q;
  if (error) return fail(res, 500, 'DB_ERROR', error.message);
  ok(res, { items: data, total: count, page, limit });
};

export const retryOne = async (req, res) => {
  const { data: log, error } = await supabase
    .from('telegram_logs').select('*').eq('id', req.params.log_id).maybeSingle();
  if (error) return fail(res, 500, 'DB_ERROR', error.message);
  if (!log) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy log');
  if (log.status === 'sent') return fail(res, 409, 'ALREADY_SENT', 'Tin này đã gửi thành công');
  if (log.status !== 'failed') return fail(res, 409, 'NOT_RETRYABLE', 'Chỉ có thể gửi lại log đang lỗi');
  const r = await tg.retryLog(log);
  r.ok ? ok(res, r, 'Đã gửi lại') : fail(res, 502, 'TELEGRAM_FAILED', r.error);
};

