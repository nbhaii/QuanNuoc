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
const nextStatus = {
  pending: 'confirmed', confirmed: 'preparing', preparing: 'ready', ready: 'completed',
};
let page = 1;
const limit = 30;
let total = 0;
let orders = [];
let currentDetail = null;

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
    const action = canConfirm ? `
      <button class="confirm-payment" data-confirm-payment="${escapeHtml(payment.id)}">Xác nhận đã thu</button>
      <div class="payment-change"><select aria-label="Phương thức thanh toán" data-method-select="${escapeHtml(order.id)}">
        <option value="cash" ${payment.method === 'cash' ? 'selected' : ''}>Tiền mặt</option>
        <option value="bank_transfer" ${payment.method === 'bank_transfer' ? 'selected' : ''}>Chuyển khoản</option>
      </select><button class="ghost" data-save-method="${escapeHtml(order.id)}">Đổi</button></div>`
      : '<span class="muted">—</span>';
    return `<tr>
      <td><strong>${escapeHtml(order.order_code)}</strong><small class="muted block">${escapeHtml(dateTime(order.created_at))}</small></td>
      <td>${escapeHtml(order.table_name || '—')}</td>
      <td><span class="status ${order.status === 'cancelled' ? 'inactive' : 'active'}">${escapeHtml(orderLabels[order.status] || order.status)}</span></td>
      <td><strong>${money(order.total_amount)}</strong><small class="muted block">${order.cup_count || 0} món</small></td>
      <td>${paymentCell(payment)}</td>
      <td class="order-actions"><button class="ghost" data-order-detail="${escapeHtml(order.id)}">Chi tiết</button>${action}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="6" class="empty">Không có đơn phù hợp.</td></tr>';
  const pages = Math.max(1, Math.ceil(total / limit));
  $('#page-label').textContent = `Trang ${page} / ${pages} · ${total} đơn`;
  $('#prev-page').disabled = page <= 1;
  $('#next-page').disabled = page >= pages;
}
async function loadOrders() {
  try {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    const status = $('#status-filter').value;
    const paymentStatus = $('#payment-filter').value;
    const dateFrom = $('#date-from').value;
    const dateTo = $('#date-to').value;
    if (status) query.set('status', status);
    if (paymentStatus) query.set('payment_status', paymentStatus);
    if (dateFrom) query.set('date_from', dateFrom);
    if (dateTo) query.set('date_to', dateTo);
    const result = await api('GET', '/api/admin/orders?' + query.toString());
    orders = result.items || [];
    total = result.total || 0;
    renderOrders();
    notify('Đã cập nhật danh sách đơn. Tự làm mới mỗi 20 giây.');
  } catch (error) {
    $('#orders-body').innerHTML = '<tr><td colspan="6" class="empty">Không tải được đơn hàng.</td></tr>';
    notify(error.message + '. Hãy đăng nhập bằng tài khoản nhân viên hoặc chủ quán.', true);
  }
}
async function openOrderDetail(orderId) {
  $('#order-detail-dialog').showModal();
  $('#order-detail-content').innerHTML = '<p class="muted">Đang tải chi tiết đơn...</p>';
  try {
    currentDetail = await api('GET', '/api/admin/orders/' + orderId);
    renderOrderDetail();
  } catch (error) {
    $('#order-detail-content').innerHTML = `<p class="notice error">${escapeHtml(error.message)}</p>`;
  }
}
function renderOrderDetail() {
  const order = currentDetail;
  if (!order) return;
  $('#detail-title').textContent = 'Đơn ' + order.order_code;
  const items = (order.order_items || []).map(item => { const c = item.customizations || {}; const toppings = (c.toppings || []).map(t => `${escapeHtml(t.name)}${t.quantity > 1 ? ' × ' + t.quantity : ''}`).join(', '); const custom = [c.sugar_level != null ? `Đường ${escapeHtml(c.sugar_level)}%` : '', c.ice_level != null ? `Đá ${escapeHtml(c.ice_level)}%` : '', toppings].filter(Boolean).join(' · '); return `
    <tr><td>${escapeHtml(item.product_name)}<small class="muted block">${escapeHtml(item.variant_name || '')}</small>
      ${custom ? `<small class="muted block">${custom}</small>` : ''}${item.note ? `<small class="muted block">Ghi chú: ${escapeHtml(item.note)}</small>` : ''}</td>
      <td>${item.quantity}</td><td>${money(Number(item.unit_price) + Number(item.customization_total || 0))}</td><td>${money(item.subtotal)}</td></tr>`; }).join('');
  const events = (order.order_events || []).map(event => `
    <li><strong>${escapeHtml(orderLabels[event.new_status] || event.new_status)}</strong>
      <small class="muted block">${escapeHtml(dateTime(event.created_at))}${event.note ? ' · ' + escapeHtml(event.note) : ''}</small></li>`).join('');
  const payment = (order.payments || []).at(-1);
  const next = nextStatus[order.status];
  const controls = next ? `<button data-next-status="${next}">Chuyển sang: ${escapeHtml(orderLabels[next])}</button>` : '';
  const cancel = !['completed', 'cancelled'].includes(order.status)
    ? '<button class="ghost danger-text" data-cancel-order>Hủy đơn</button>' : '';
  $('#order-detail-content').innerHTML = `
    <div class="detail-summary">
      <p><strong>Bàn:</strong> ${escapeHtml(order.dining_tables?.table_name || '—')} · <strong>Trạng thái:</strong> ${escapeHtml(orderLabels[order.status] || order.status)}</p>
      <p><strong>Thời gian:</strong> ${escapeHtml(dateTime(order.created_at))}</p>
      <p><strong>Tổng tiền:</strong> ${money(order.total_amount)}</p>
      <p><strong>Thanh toán:</strong> ${payment ? paymentCell(payment) : 'Chưa có khoản thanh toán'}</p>
      ${order.note ? `<p><strong>Ghi chú đơn:</strong> ${escapeHtml(order.note)}</p>` : ''}
    </div>
    <h3>Món đã gọi</h3>
    <div class="scroll"><table><thead><tr><th>Món</th><th>SL</th><th>Đơn giá</th><th>Thành tiền</th></tr></thead><tbody>${items || '<tr><td colspan="4">Không có món.</td></tr>'}</tbody></table></div>
    <h3>Lịch sử trạng thái</h3><ol class="order-timeline">${events || '<li>Chưa có lịch sử.</li>'}</ol>
    <div class="row detail-actions">${controls}${cancel}</div>`;
}
$('#refresh-orders').addEventListener('click', loadOrders);
$('#status-filter').addEventListener('change', () => { page = 1; loadOrders(); });
$('#payment-filter').addEventListener('change', () => { page = 1; loadOrders(); });
$('#date-from').addEventListener('change', () => { page = 1; loadOrders(); });
$('#date-to').addEventListener('change', () => { page = 1; loadOrders(); });
$('#search-orders').addEventListener('input', renderOrders);
$('#prev-page').addEventListener('click', () => { if (page > 1) { page -= 1; loadOrders(); } });
$('#next-page').addEventListener('click', () => {
  if (page * limit < total) { page += 1; loadOrders(); }
});
$('#close-detail').addEventListener('click', () => $('#order-detail-dialog').close());

document.addEventListener('click', async event => {
  const detailButton = event.target.closest('[data-order-detail]');
  const confirmButton = event.target.closest('[data-confirm-payment]');
  const saveMethodButton = event.target.closest('[data-save-method]');
  const nextButton = event.target.closest('[data-next-status]');
  const cancelButton = event.target.closest('[data-cancel-order]');

  if (detailButton) return openOrderDetail(detailButton.dataset.orderDetail);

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
      if (currentDetail?.id === order.id) await openOrderDetail(order.id);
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

  if (nextButton && currentDetail) {
    try {
      await api('PATCH', '/api/admin/orders/' + currentDetail.id + '/status', { status: nextButton.dataset.nextStatus });
      await openOrderDetail(currentDetail.id);
      await loadOrders();
    } catch (error) { notify(error.message, true); }
  }

  if (cancelButton && currentDetail) {
    const reason = prompt('Nhập lý do hủy đơn (ít nhất 3 ký tự):');
    if (!reason) return;
    try {
      await api('POST', '/api/admin/orders/' + currentDetail.id + '/cancel', { reason });
      await openOrderDetail(currentDetail.id);
      await loadOrders();
    } catch (error) { notify(error.message, true); }
  }
});

loadOrders();
setInterval(() => {
  if (!document.hidden) loadOrders();
}, 20000);
