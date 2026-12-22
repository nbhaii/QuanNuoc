const $orders = (selector) => document.querySelector(selector);
const orderStatusText = {
  pending: 'Chờ xác nhận', confirmed: 'Đã xác nhận', preparing: 'Đang chuẩn bị',
  ready: 'Sẵn sàng', completed: 'Hoàn thành', cancelled: 'Đã hủy'
};
const productActionButton = (label, action) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.addEventListener('click', action); return b; };
const nextOrderStatus = {
  pending: 'confirmed', confirmed: 'preparing', preparing: 'ready', ready: 'completed'
};
let ordersCache = [];
let loadingOrders = false;

const moneyOrder = (value) => Number(value || 0).toLocaleString('vi-VN') + 'đ';
const timeOrder = (value) => new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

function cell(text) {
  const td = document.createElement('td');
  td.textContent = text ?? '';
  return td;
}

function renderOrders() {
  const body = $orders('#orders-body');
  const term = $orders('#order-search').value.trim().toLocaleLowerCase('vi');
  const status = $orders('#order-status').value;
  const filtered = ordersCache.filter((o) =>
    (!status || o.status === status) &&
    (!term || o.order_code.toLocaleLowerCase('vi').includes(term) ||
      (o.dining_tables?.table_name || '').toLocaleLowerCase('vi').includes(term))
  );
  body.replaceChildren();
  if (!filtered.length) {
    const row = document.createElement('tr');
    const empty = cell('Không có đơn phù hợp.');
    empty.colSpan = 7;
    empty.className = 'empty';
    row.appendChild(empty);
    body.appendChild(row);
    return;
  }
  for (const order of filtered) {
    const row = document.createElement('tr');
    row.append(
      cell(order.order_code),
      cell(order.order_type === 'dine_in' ? 'Tại bàn' : 'Mang về'),
      cell(order.dining_tables?.table_name || 'Mang về'),
      cell(orderStatusText[order.status] || order.status),
      cell(moneyOrder(order.total_amount)),
      cell(timeOrder(order.created_at))
    );
    const actions = document.createElement('td');
    const next = nextOrderStatus[order.status];
    if (next) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = orderStatusText[next];
      button.addEventListener('click', () => updateStatus(order.id, next));
      actions.appendChild(button);
    }
    const payment = order.payments?.[0];
    if (payment && ['unpaid', 'pending'].includes(payment.status)) {
      actions.appendChild(productActionButton('Xác nhận thu', async () => {
        const amount = moneyOrder(payment.amount);
        if (!confirm('Xác nhận đã nhận đủ ' + amount + '?')) return;
        try { await api('PATCH', '/api/admin/payments/' + payment.id + '/confirm'); await loadOrders(); }
        catch (error) { alert(error.message); }
      }));
    }
    if (typeof printBill === 'function') actions.appendChild(productActionButton('In bill', () => printBill(order.id)));
    const currentRole = JSON.parse(sessionStorage.getItem('admin_user') || '{}').role;
    if (!['completed', 'cancelled'].includes(order.status) &&
        !(currentRole === 'STAFF' && ['preparing', 'ready'].includes(order.status))) {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'ghost';
      cancel.textContent = 'Hủy';
      cancel.addEventListener('click', () => cancelOrder(order.id));
      actions.appendChild(cancel);
    }
    if (!actions.childNodes.length) actions.textContent = '—';
    row.appendChild(actions);
    body.appendChild(row);
  }
}

async function loadOrders() {
  if (loadingOrders) return;
  loadingOrders = true;
  try {
    const status = $orders('#order-status').value;
    const query = status ? '?status=' + encodeURIComponent(status) : '';
    ordersCache = await api('GET', '/api/admin/orders?limit=100' + (query ? '&' + query.slice(1) : ''));
    renderOrders();
    $orders('#order-message').textContent = 'Đã cập nhật ' + new Date().toLocaleTimeString('vi-VN');
  } catch (error) {
    $orders('#order-message').textContent = error.message;
  } finally {
    loadingOrders = false;
  }
}

async function updateStatus(id, status) {
  try {
    await api('PATCH', '/api/admin/orders/' + encodeURIComponent(id) + '/status', { status });
    await loadOrders();
  } catch (error) {
    alert(error.message);
  }
}

async function cancelOrder(id) {
  const reason = prompt('Nhập lý do hủy đơn:');
  if (!reason?.trim()) return;
  try {
    await api('POST', '/api/admin/orders/' + encodeURIComponent(id) + '/cancel', { reason: reason.trim() });
    await loadOrders();
  } catch (error) {
    alert(error.message);
  }
}

$orders('#order-search').addEventListener('input', renderOrders);
$orders('#order-status').addEventListener('change', loadOrders);
$orders('#refresh-orders').addEventListener('click', loadOrders);
loadOrders();
setInterval(loadOrders, 5000);
