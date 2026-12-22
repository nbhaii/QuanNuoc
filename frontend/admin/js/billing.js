// Giả định: api(), API_BASE, getAccessToken(), reloadOrderDetail() có sẵn trong code GĐ5.

// ===== Xác nhận thu tiền =====
async function confirmPayment(order) {
  const pay = order.payments?.[0];
  if (!pay) return alert('Đơn chưa có thanh toán');
  const amount = Number(pay.amount).toLocaleString('vi-VN') + 'đ';
  const msg = pay.method === 'bank_transfer'
    ? `Bạn ĐÃ KIỂM TRA app ngân hàng và nhận đủ ${amount}?`
    : `Xác nhận đã thu ${amount} tiền mặt?`;
  if (!confirm(msg)) return;
  try {
    await api('PATCH', `/api/admin/payments/${pay.id}/confirm`);
    await reloadOrderDetail(order.id);
  } catch (e) { alert(e.message); }
}

async function changePaymentMethod(order, method) {
  try {
    await api('POST', `/api/admin/orders/${order.id}/payments`, { method });
    await reloadOrderDetail(order.id);
  } catch (e) { alert(e.message); }
}

// ===== In bill =====
async function printBill(orderId) {
  try {
    const { copy_number } = await api('POST', `/api/admin/orders/${orderId}/print-bill`);
    const res = await fetch(`${API_BASE}/api/admin/orders/${orderId}/receipt?copy=${copy_number}`, {
      headers: { Authorization: `Bearer ${getAccessToken()}` },
    });
    if (!res.ok) throw new Error('Không tải được bill');
    const html = await res.text();

    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    frame.srcdoc = html; // srcdoc: không bị CSP chặn như blob:
    frame.onload = () => {
      frame.contentWindow.focus();
      frame.contentWindow.print();
      setTimeout(() => frame.remove(), 60000);
    };
    document.body.appendChild(frame);
  } catch (e) { alert(e.message); }
}
