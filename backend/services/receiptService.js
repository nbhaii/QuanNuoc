import { vnDateTime } from '../utils/dateVN.js';

const esc = (s) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const money = (n) => Number(n).toLocaleString('vi-VN') + 'đ';

const PAY_METHOD = { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản' };
const PAY_STATUS = {
  unpaid: 'CHƯA THANH TOÁN', pending: 'CHỜ XÁC NHẬN', paid: 'ĐÃ THANH TOÁN',
  refunded: 'ĐÃ HOÀN TIỀN', cancelled: 'ĐÃ HỦY',
};

function buildReceiptHtml(o, info = {}, copy = 1) {
  const pay = o.payments?.[0];
  const rows = (o.order_items || []).map((i) => {
    const c = i.customizations || {};
    const toppings = (c.toppings || []).map(t => `${esc(t.name)}${t.quantity > 1 ? ' x ' + t.quantity : ''}`).join(', ');
    const custom = [c.sugar_level != null ? `Đường ${esc(c.sugar_level)}%` : '', c.ice_level != null ? `Đá ${esc(c.ice_level)}%` : '', toppings].filter(Boolean).join(' · ');
    return `
    <div class="item">
      <div>${esc(i.product_name)} (${esc(i.variant_name)})</div>
      <div class="row"><span>${i.quantity} x ${money(Number(i.unit_price) + Number(i.customization_total || 0))}</span><span>${money(i.subtotal)}</span></div>
      ${custom ? `<div class="note">${custom}</div>` : ''}
      ${i.note ? `<div class="note">* ${esc(i.note)}</div>` : ''}
    </div>`;
  }).join('');

  const where = o.order_type === 'dine_in'
    ? `Bàn: ${esc(o.dining_tables?.table_name)}`
    : `Mang về: ${esc(o.customer_name)} - ${esc(o.customer_phone)}`;

  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8">
<title>Bill ${esc(o.order_code)}</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body { width: 72mm; margin: 0 auto; padding: 4mm 0; font: 12px/1.4 "Courier New", monospace; color: #000; }
  .c { text-align: center; } .b { font-weight: bold; }
  h1 { font-size: 16px; margin: 0 0 2px; }
  hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
  .row { display: flex; justify-content: space-between; gap: 6px; }
  .item { margin-bottom: 4px; } .note { font-style: italic; }
  .total { font-size: 15px; font-weight: bold; }
  .copy { border: 1px solid #000; display: inline-block; padding: 0 6px; margin-top: 4px; }
</style></head><body>
  <div class="c">
    <h1>${esc(info.name || 'NHÀ HÀNG')}</h1>
    ${info.address ? `<div>${esc(info.address)}</div>` : ''}
    ${info.phone ? `<div>ĐT: ${esc(info.phone)}</div>` : ''}
  </div>
  <hr>
  <div class="c b">HÓA ĐƠN</div>
  <div class="row"><span>Mã đơn:</span><span class="b">${esc(o.order_code)}</span></div>
  <div>${where}</div>
  <div>Giờ: ${esc(vnDateTime(o.created_at))}</div>
  <hr>
  ${rows}
  <hr>
  <div class="row"><span>Tạm tính</span><span>${money(o.subtotal)}</span></div>
  ${Number(o.discount) > 0 ? `<div class="row"><span>Giảm giá</span><span>-${money(o.discount)}</span></div>` : ''}
  <div class="row total"><span>TỔNG</span><span>${money(o.total_amount)}</span></div>
  <div class="row"><span>${esc(PAY_METHOD[pay?.method] || '-')}</span><span>${esc(PAY_STATUS[pay?.status] || '-')}</span></div>
  ${o.note ? `<hr><div>Ghi chú: ${esc(o.note)}</div>` : ''}
  <hr>
  <div class="c">Cảm ơn quý khách!</div>
  ${copy > 1 ? `<div class="c"><span class="copy">BẢN IN LẠI #${copy}</span></div>` : ''}
</body></html>`;
}

export { buildReceiptHtml };
