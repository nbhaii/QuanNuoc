const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => Number(n || 0).toLocaleString('vi-VN') + 'đ';

// randomUUID chỉ có trên https/localhost, nên tự sinh để test được qua IP mạng LAN
function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
async function api(path, options = {}) {
  let res, body;
  try {
    res = await fetch(window.API_BASE + path, { ...options,
      headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000) });
    body = await res.json();
  } catch {
    throw Object.assign(new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.'), { status: res?.status || 0 });
  }
  if (!res.ok || !body.success)
    throw Object.assign(new Error(body.message || 'Có lỗi xảy ra'), { status: res.status, code: body.error });
  return body.data;
}
function bankHtml(bank, amount) {
  if (!bank) return '<p>Vui lòng hỏi nhân viên thông tin chuyển khoản.</p>';
  return `<div class="box"><h3>Chuyển khoản</h3>
    ${bank.qr_image_url ? `<img class="qr" src="${esc(bank.qr_image_url)}" alt="QR ngân hàng">` : ''}
    <p>${esc(bank.bank_name)}<br><b class="big">${esc(bank.account_number)}</b><br>${esc(bank.account_name || bank.account_holder)}</p>
    <p>Số tiền: <b>${money(amount)}</b></p>
    <p>Nhân viên sẽ kiểm tra và xác nhận đã nhận tiền.</p></div>`;
}
