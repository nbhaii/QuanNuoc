const $ = (selector, root = document) => root.querySelector(selector);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const statusLabels = { empty: 'Trống', occupied: 'Có khách', reserved: 'Đã đặt' };
let tables = [];
let activeQrTable = null;

function notify(message, error = false) {
  const el = $('#tables-notice');
  el.textContent = message;
  el.classList.toggle('error', error);
}
function renderTables() {
  $('#tables-body').innerHTML = tables.length ? tables.map(table => `
    <tr>
      <td><strong>${escapeHtml(table.table_name)}</strong></td>
      <td>${escapeHtml(table.zone || '—')}</td>
      <td>${table.capacity ?? '—'}</td>
      <td><span class="status ${table.status === 'empty' ? 'active' : 'pending'}">${escapeHtml(statusLabels[table.status] || table.status)}</span>
        <small class="muted block">${table.is_active ? 'Đang hoạt động' : 'Đã ẩn'}</small></td>
      <td><button class="ghost" data-show-qr="${table.id}" ${table.is_active ? '' : 'disabled'}>Xem / In QR</button></td>
      <td class="actions">
        <button class="ghost" data-edit-table="${table.id}">Sửa</button>
        <button class="ghost" data-toggle-table="${table.id}">${table.is_active ? 'Ẩn bàn' : 'Hiện bàn'}</button>
        <button class="ghost" data-reset-qr="${table.id}" ${table.is_active ? '' : 'disabled'}>Đổi QR</button>
      </td>
    </tr>`).join('') : '<tr><td colspan="6" class="empty">Chưa có bàn nào.</td></tr>';
}
async function loadTables() {
  try {
    tables = await api('GET', '/api/admin/tables');
    renderTables();
    notify('Đã tải danh sách bàn.');
  } catch (error) {
    $('#tables-body').innerHTML = '<tr><td colspan="6" class="empty">Không tải được danh sách bàn.</td></tr>';
    notify(error.message + '. Hãy đăng nhập bằng tài khoản OWNER.', true);
  }
}
function openEditor(table = null) {
  const form = $('#table-form');
  form.reset();
  form.dataset.id = table?.id || '';
  form.elements.table_name.value = table?.table_name || '';
  form.elements.zone.value = table?.zone || '';
  form.elements.capacity.value = table?.capacity ?? '';
  $('#table-form-title').textContent = table ? 'Sửa thông tin bàn' : 'Thêm bàn mới';
  $('#table-editor').showModal();
}
function showQr(table) {
  activeQrTable = table;
  $('#qr-title').textContent = 'Mã QR — ' + table.table_name;
  $('#qr-code').innerHTML = '';
  $('#qr-link').textContent = table.customer_url || '';
  $('#qr-link').href = table.customer_url || '#';
  $('#qr-link').hidden = !table.customer_url;
  $('#copy-qr-link').disabled = !table.customer_url;
  $('#print-qr').disabled = !table.customer_url;
  if (!table.customer_url) {
    $('#qr-hint').textContent = 'Chưa cấu hình CUSTOMER_BASE_URL ở backend. Hãy cấu hình URL trang khách rồi tải lại.';
  } else if (typeof QRCode === 'undefined') {
    $('#qr-hint').textContent = 'Không tải được thư viện tạo QR. Hãy kiểm tra kết nối Internet rồi thử lại.';
  } else {
    $('#qr-hint').textContent = 'Khách quét mã này để mở trang gọi món cho ' + table.table_name + '.';
    new QRCode($('#qr-code'), { text: table.customer_url, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });
  }
  $('#qr-dialog').showModal();
}
$('#add-table').addEventListener('click', () => openEditor());
document.addEventListener('click', async event => {
  const close = event.target.closest('[data-close]');
  if (close) { $('#' + close.dataset.close).close(); return; }
  const edit = event.target.closest('[data-edit-table]');
  const toggle = event.target.closest('[data-toggle-table]');
  const show = event.target.closest('[data-show-qr]');
  const reset = event.target.closest('[data-reset-qr]');
  if (edit) return openEditor(tables.find(table => table.id === edit.dataset.editTable));
  if (show) {
    const table = tables.find(item => item.id === show.dataset.showQr);
    if (table) showQr(table);
  }
  if (toggle) {
    const table = tables.find(item => item.id === toggle.dataset.toggleTable);
    if (!table) return;
    if (table.is_active && table.status !== 'empty') {
      notify('Chỉ có thể ẩn bàn khi bàn đang trống.', true);
      return;
    }
    try {
      await api('PATCH', '/api/admin/tables/' + table.id, { is_active: !table.is_active });
      notify(table.is_active ? 'Đã ẩn bàn.' : 'Đã bật lại bàn.');
      await loadTables();
    } catch (error) { notify(error.message, true); }
  }
  if (reset) {
    const table = tables.find(item => item.id === reset.dataset.resetQr);
    if (!table || !confirm('Đổi mã QR của ' + table.table_name + '? Mã cũ sẽ mất hiệu lực ngay. Bạn cần in lại và thay mã trên bàn.')) return;
    try {
      const updated = await api('POST', '/api/admin/tables/' + table.id + '/reset-qr');
      notify('Đã đổi mã QR. Hãy in và thay mã cũ tại bàn.');
      await loadTables();
      showQr(updated);
    } catch (error) { notify(error.message, true); }
  }
});
$('#table-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const body = {
    table_name: form.elements.table_name.value.trim(),
    zone: form.elements.zone.value.trim() || null,
    capacity: form.elements.capacity.value ? Number(form.elements.capacity.value) : null,
  };
  try {
    if (form.dataset.id) await api('PATCH', '/api/admin/tables/' + form.dataset.id, body);
    else await api('POST', '/api/admin/tables', body);
    $('#table-editor').close();
    notify('Đã lưu thông tin bàn.');
    await loadTables();
  } catch (error) { notify(error.message, true); }
});
$('#copy-qr-link').addEventListener('click', async () => {
  if (!activeQrTable?.customer_url) return;
  try {
    await navigator.clipboard.writeText(activeQrTable.customer_url);
    notify('Đã sao chép liên kết QR.');
  } catch {
    notify('Không thể sao chép tự động. Hãy chọn và sao chép liên kết đang hiển thị.', true);
  }
});
$('#print-qr').addEventListener('click', () => {
  const canvas = $('#qr-code canvas');
  const image = $('#qr-code img');
  const src = canvas?.toDataURL('image/png') || image?.src;
  if (!src || !activeQrTable) return;
  const popup = window.open('', '_blank', 'width=420,height=520');
  if (!popup) { notify('Trình duyệt đang chặn cửa sổ in. Hãy cho phép popup rồi thử lại.', true); return; }
  popup.document.write(`<!doctype html><html lang="vi"><head><title>QR ${escapeHtml(activeQrTable.table_name)}</title>
    <style>body{font-family:Arial,sans-serif;text-align:center;padding:24px}img{width:260px;height:260px}h1{font-size:24px}</style></head>
    <body><h1>${escapeHtml(activeQrTable.table_name)}</h1><img src="${src}" alt="Mã QR bàn"><p>Quét mã để gọi món</p>
    <script>window.onload=()=>{window.print()}<\/script></body></html>`);
  popup.document.close();
});
loadTables();
