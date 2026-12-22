import { supabaseAdmin as supabase } from '../config/supabase.js';
import { env } from '../config/env.js';

const MAX_RETRY = 3;

const esc = (s) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const money = (n) => Number(n).toLocaleString('vi-VN') + 'đ';
const vnTime = (d) =>
  new Date(d).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

const PAY_METHOD = { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản' };
const PAY_STATUS = {
  unpaid: 'Chưa thanh toán',
  pending: 'Chờ xác nhận CK',
  paid: 'Đã thanh toán',
  refunded: 'Đã hoàn tiền',
  cancelled: 'Đã hủy',
};

// ---------- Gửi 1 tin nhắn ----------
async function sendMessage(chatId, text) {
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error('Thiếu TELEGRAM_BOT_TOKEN trong .env');

  let res;
  try {
    res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (e) {
    throw new Error(`Lỗi mạng: ${e.message}`);
  }
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(data.description || `HTTP ${res.status}`);
  return data;
}

// ---------- Dựng nội dung tin nhắn đơn ----------
async function buildOrderMessage(orderId) {
  const { data: o, error } = await supabase
    .from('orders')
    .select(`*, dining_tables(table_name, zone),
             order_items(product_name, variant_name, quantity, note, subtotal),
             payments(method, status)`)
    .eq('id', orderId)
    .single();
  if (error || !o) throw new Error('Không tìm thấy đơn để dựng tin nhắn');

  const pay = o.payments?.[0];
  const where =
    o.order_type === 'dine_in'
      ? `🍽 Bàn: <b>${esc(o.dining_tables?.table_name)}</b>${o.dining_tables?.zone ? ` (${esc(o.dining_tables.zone)})` : ''}`
      : `🥡 <b>MANG VỀ</b>\n👤 ${esc(o.customer_name)} - ${esc(o.customer_phone)}`;

  const items = (o.order_items || [])
    .map((i) => {
      let line = `• ${esc(i.product_name)} (${esc(i.variant_name)}) x${i.quantity} — ${money(i.subtotal)}`;
      if (i.note) line += `\n   📝 ${esc(i.note)}`;
      return line;
    })
    .join('\n');

  return [
    `🔔 <b>ĐƠN MỚI</b> <code>${esc(o.order_code)}</code>`,
    where,
    `🕐 ${vnTime(o.created_at)}`,
    '',
    items,
    '',
    o.note ? `📝 Ghi chú đơn: ${esc(o.note)}` : null,
    `💰 Tổng: <b>${money(o.total_amount)}</b>`,
    `💳 ${PAY_METHOD[pay?.method] || '-'} · ${PAY_STATUS[pay?.status] || '-'}`,
    `📌 Trạng thái: pending`,
  ]
    .filter((l) => l !== null)
    .join('\n');
}

// ---------- Gửi thông báo đơn mới (gọi fire-and-forget) ----------
async function notifyNewOrder(orderId) {
  const { data: recipients, error: recipientsError } = await supabase
    .from('telegram_recipients')
    .select('chat_id')
    .eq('is_active', true);
  if (recipientsError) throw new Error(`Không đọc được danh sách người nhận Telegram: ${recipientsError.message}`);
  if (!recipients?.length) return;

  const text = await buildOrderMessage(orderId);
  let anySent = false;

  for (const r of recipients) {
    const { data: log, error: insertError } = await supabase
      .from('telegram_logs')
      .insert({ order_id: orderId, chat_id: r.chat_id, status: 'pending' })
      .select('id')
      .single();

    // Không gửi nếu không tạo được log: tránh gửi một tin không thể theo dõi/retry.
    if (insertError || !log?.id) {
      console.error('[telegram] không tạo được log gửi tin:', insertError?.message || 'missing log id');
      continue;
    }

    try {
      await sendMessage(r.chat_id, text);
      anySent = true;
      const { error: updateError } = await supabase
        .from('telegram_logs')
        .update({ status: 'sent', error_message: null })
        .eq('id', log.id);
      if (updateError) console.error('[telegram] không cập nhật được log sent:', updateError.message);
    } catch (e) {
      const { error: updateError } = await supabase
        .from('telegram_logs')
        .update({ status: 'failed', error_message: e.message.slice(0, 500) })
        .eq('id', log.id);
      if (updateError) console.error('[telegram] không lưu được lỗi gửi tin:', updateError.message);
    }
  }

  if (anySent) {
    await supabase
      .from('orders')
      .update({ telegram_notified_at: new Date().toISOString() })
      .eq('id', orderId);
  }
}

// ---------- Gửi lại 1 log ----------
async function retryLog(log) {
  try {
    if (!log.order_id) throw new Error('Đơn đã bị xóa, không thể gửi lại');
    const text = await buildOrderMessage(log.order_id);
    await sendMessage(log.chat_id, text);
    await supabase.from('telegram_logs').update({ status: 'sent', error_message: null }).eq('id', log.id);
    await supabase
      .from('orders')
      .update({ telegram_notified_at: new Date().toISOString() })
      .eq('id', log.order_id)
      .is('telegram_notified_at', null);
    return { ok: true };
  } catch (e) {
    await supabase
      .from('telegram_logs')
      .update({
        status: 'failed',
        error_message: e.message.slice(0, 500),
        retry_count: (log.retry_count || 0) + 1,
      })
      .eq('id', log.id);
    return { ok: false, error: e.message };
  }
}

// ---------- Cron: quét log lỗi ----------
async function retryFailed() {
  const { data: logs, error } = await supabase
    .from('telegram_logs')
    .select('*')
    .eq('status', 'failed')
    .lt('retry_count', MAX_RETRY)
    .order('created_at', { ascending: true })
    .limit(50);
  if (error) throw new Error(`Không đọc được log Telegram cần retry: ${error.message}`);
  for (const log of logs || []) await retryLog(log);
  return logs?.length || 0;
}

// ---------- Gửi thử ----------
async function sendTest(chatId) {
  const text = '✅ <b>Kết nối Telegram thành công!</b>\nBot đã sẵn sàng gửi thông báo đơn hàng.';
  let targets;
  if (chatId) {
    targets = [chatId];
  } else {
    const { data, error } = await supabase
      .from('telegram_recipients')
      .select('chat_id')
      .eq('is_active', true);
    if (error) throw new Error(`Không đọc được danh sách người nhận Telegram: ${error.message}`);
    targets = (data || []).map((r) => r.chat_id);
  }
  if (!targets.length) throw new Error('Chưa có người nhận nào đang bật');

  const results = [];
  for (const id of targets) {
    try {
      await sendMessage(id, text);
      results.push({ chat_id: id, ok: true });
    } catch (e) {
      results.push({ chat_id: id, ok: false, error: e.message });
    }
  }
  return results;
}

export { notifyNewOrder, retryLog, retryFailed, sendTest, MAX_RETRY };
