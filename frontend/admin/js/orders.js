const $ = (selector, root = document) => root.querySelector(selector);
const money = value => new Intl.NumberFormat('vi-VN').format(Number(value || 0)) + 'đ';
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const orderLabels = {
  pending: 'Chờ xác nhận', confirmed: 'Đã xác nhận', preparing: 'Đang pha chế',
  ready: 'Sẵn sàng', completed: 'Hoàn thành', cancelled: 'Đã hủy',
};
const paymentLabels = {
  unpaid: 'Chưa thu tiền', pending: 'Chờ đối chiếu', paid: 'Đã thanh toán',
  refunded: 'Đã hoàn tiền', cancelled: 'Đã hủy',
};
let page = 1;
const limit = 30;
let total = 0;
let orders = [];

function notify(message, error = false) {
  const el = $('#orders-notice');
  el.textContent = message;
  el.classList.toggle('error', error);
}
function dateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('vi-VN');
}
function paymentCell(payment) {
  if (!payment) return '<span class="status inactive">Chưa có thanh toán</span>';
  const method = payment.method === 'bank_transfer' ? 'Chuyển khoản' : 'Tiền mặt';
  const status = payment.status || 'unpaid';
  const cls = status === 'paid' ? 'active' : (status === 'cancelled' || status === 'refunded' ? 'inactive' : 'pending');
  const confirmed = status === 'paid'
    ? `<small class="muted block">Đã nhận lúc ${escapeHtml(dateTime(payment.paid_at))}</small><small class="muted block">Mã NV: ${escapeHtml((payment.confirmed_by || '').slice(0, 8) || '—')}</small>`
    : '';
  return `<span class="status ${cls}">${escapeHtml(paymentLabels[status] || status)}</span>
    <small class="muted block">${method} · ${money(payment.amount)}</small>${confirmed}`;
}
function renderOrders() {
  const keyword = $('#search-orders').value.trim().toLocaleLowerCase('vi');
  const visible = orders.filter(order => {
    const haystack = [order.order_code, order.table_name, order.order_type].join(' ').toLocaleLowerCase('vi');
    return !keyword || haystack.includes(keyword);
  });
  $('#orders-body').innerHTML = visible.length ? visible.map(order => {
    const payment = order.payment;
    const canConfirm = payment && ['unpaid', 'pending'].includes(payment.status) && order.status !== 'cancelled';
    const canChange = canConfirm;
    const action = canConfirm ? `
      <button class="confirm-payment" data-confirm-payment="${escapeHtml(payment.id)}" data-method="${escapeHtml(payment.method)}">Xác nhận đã thu</button>
      ${canChange ? `<div class="payment-change"><select aria-label="Phương thức thanh toán" data-method-select="${escapeHtml(order.id)}">
        <option value="cash" ${payment.method === 'cash' ? 'selected' : ''}>Tiền mặt</option>
        <option value="bank_transfer" ${payment.method === 'bank_transfer' ? 'selected' : ''}>Chuyển khoản</option>
      </select><button class="ghost" data-save-method="${escapeHtml(order.id)}">Đổi</button></div>` : ''}`
      : '<span class="muted">Không có thao tác</span>';
    return `<tr>
      <td><strong>${escapeHtml(order.order_code)}</strong><small class="muted block">${escapeHtml(dateTime(order.created_at))}</small></td>
      <td>${escapeHtml(order.table_name || '—')}</td>
      <td><span class="status ${order.status === 'cancelled' ? 'inactive' : 'active'}">${escapeHtml(orderLabels[order.status] || order.status)}</span></td>
      <td><strong>${money(order.total_amount)}</strong></td>
      <td>${paymentCell(payment)}</td>
      <td class="order-actions">${action}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="6" class="empty">Không có đơn phù hợp.</td></tr>';
  const pages = Math.max(1, Math.ceil(total / limit));
  $('#page-label').textContent = `Trang ${page} / ${pages} · ${total} đơn`;
  $('#prev-page').disabled = page <= 1;
  $('#next-page').disabled = page >= pages;
}
async function loadOrders() {
  $('#orders-body').innerHTML = '<tr><td colspan="6" class="empty">Đang tải đơn hàng...</td></tr>';
  try {
    const status = $('#status-filter').value;
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) query.set('status', status);
    const result = await api('GET', '/api/admin/orders?' + query.toString());
    orders = result.items || [];
    total = result.total || 0;
    renderOrders();
    notify('Đã tải danh sách đơn hàng.');
  } catch (error) {
    $('#orders-body').innerHTML = '<tr><td colspan="6" class="empty">Không tải được đơn hàng.</td></tr>';
    notify(error.message + '. Hãy đăng nhập bằng tài khoản nhân viên hoặc chủ quán.', true);
  }
}
$('#refresh-orders').addEventListener('click', loadOrders);
$('#status-filter').addEventListener('change', () => { page = 1; loadOrders(); });
$('#search-orders').addEventListener('input', renderOrders);
$('#prev-page').addEventListener('click', () => { if (page > 1) { page -= 1; loadOrders(); } });
$('#next-page').addEventListener('click', () => {
  if (page * limit < total) { page += 1; loadOrders(); }
});
document.addEventListener('click', async event => {
  const confirmButton = event.target.closest('[data-confirm-payment]');
  const saveMethodButton = event.target.closest('[data-save-method]');
  if (confirmButton) {
    const paymentId = confirmButton.dataset.confirmPayment;
    const order = orders.find(row => row.payment?.id === paymentId);
    const payment = order?.payment;
    if (!payment) return;
    const amount = money(payment.amount);
    const prompt = payment.method === 'bank_transfer'
      ? `Bạn đã kiểm tra ứng dụng ngân hàng và xác nhận đã nhận đủ ${amount} cho đơn ${order.order_code}?`
      : `Xác nhận đã thu đủ ${amount} tiền mặt cho đơn ${order.order_code}?`;
    if (!confirm(prompt)) return;
    confirmButton.disabled = true;
    try {
      await api('PATCH', '/api/admin/payments/' + paymentId + '/confirm');
      notify('Đã xác nhận thanh toán đơn ' + order.order_code + '.');
      await loadOrders();
    } catch (error) {
      notify(error.message, true);
      confirmButton.disabled = false;
    }
  }
  if (saveMethodButton) {
    const orderId = saveMethodButton.dataset.saveMethod;
    const select = document.querySelector('[data-method-select="' + CSS.escape(orderId) + '"]');
    const method = select?.value;
    if (!method) return;
    try {
      await api('POST', '/api/admin/orders/' + orderId + '/payments', { method });
      notify('Đã đổi phương thức thanh toán.');
      await loadOrders();
    } catch (error) { notify(error.message, true); }
  }
});
loadOrders();
