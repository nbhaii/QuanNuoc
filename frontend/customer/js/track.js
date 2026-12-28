const code = new URLSearchParams(location.search).get('code');
const STATUS = { pending:'Chờ xác nhận', confirmed:'Đã xác nhận', preparing:'Đang chuẩn bị', ready:'Sẵn sàng', completed:'Hoàn thành', cancelled:'Đã hủy' };
const PAY = { unpaid:'Chưa thanh toán', pending:'Chờ xác nhận tiền', paid:'Đã thanh toán', refunded:'Đã hoàn tiền', cancelled:'Đã hủy' };
let bank;

async function poll() {
  try {
    const o = await api('/api/orders/track/' + encodeURIComponent(code));
    if (bank === undefined && o.payment.method === 'bank_transfer')
      bank = await api('/api/settings/public').then(s => s.bank_info).catch(() => undefined);
    const time = t => new Date(t).toLocaleTimeString('vi-VN', { timeZone:'Asia/Ho_Chi_Minh', hour:'2-digit', minute:'2-digit' });
    $('#view').innerHTML = `<h2 class="status ${esc(o.status)}">${STATUS[o.status]}</h2>
      <p>Đơn ${esc(o.order_code)}${o.table_name ? ', ' + esc(o.table_name) : ', mang về'}</p>
      <ol class="timeline">${o.events.map(e => `<li>${STATUS[e.new_status]} <time>${time(e.created_at)}</time></li>`).join('')}</ol>
      ${o.items.map(i => { const c = i.customizations || {}; const toppings = (c.toppings || []).map(t => `${esc(t.name)}${t.quantity > 1 ? ' × ' + t.quantity : ''}`).join(', '); const detail = [c.sugar_level != null ? `Đường ${esc(c.sugar_level)}%` : '', c.ice_level != null ? `Đá ${esc(c.ice_level)}%` : '', toppings].filter(Boolean).join(' · '); return `<div class="sum"><span>${i.quantity} × ${esc(i.product_name)} (${esc(i.variant_name)})<small>${detail}</small></span><span>${money(i.subtotal)}</span></div>`; }).join('')}
      <div class="sum total"><span>Tổng cộng</span><span>${money(o.total_amount)}</span></div>
      <p>${o.payment.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}: ${PAY[o.payment.status]}</p>
      ${o.payment.method === 'bank_transfer' && o.payment.status === 'pending' && o.status !== 'cancelled' ? bankHtml(bank, o.total_amount) : ''}`;
    $('#error').textContent = '';
    if (o.status === 'completed' || o.status === 'cancelled') return;
  } catch (ex) {
    $('#error').textContent = ex.message;
    if (ex.status === 404) return;
  }
  setTimeout(poll, 5000);
}
if (code) poll(); else $('#view').textContent = 'Thiếu mã đơn.';
