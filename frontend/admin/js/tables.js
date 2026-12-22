const $tables = (selector) => document.querySelector(selector);
let tableRows = [];
async function loadTables() {
  try {
    tableRows = await api('GET', '/api/admin/tables');
    renderTables();
    $tables('#table-message').textContent = '';
  } catch (error) { $tables('#table-message').textContent = error.message; }
}
function tableCell(value) {
  const td = document.createElement('td'); td.textContent = value ?? ''; return td;
}
function tableButton(label, action) {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.addEventListener('click', action); return b;
}
function renderTables() {
  const body = $tables('#tables-body'); body.replaceChildren();
  for (const table of tableRows) {
    const row = document.createElement('tr');
    row.append(tableCell(table.table_name), tableCell(table.zone || '—'), tableCell(table.capacity || '—'), tableCell(table.is_active ? table.status : 'Đã khóa'));
    const qrCell = document.createElement('td');
    qrCell.appendChild(tableButton('Xem / In QR', () => showQr(table)));
    row.appendChild(qrCell);
    const actions = document.createElement('td');
    actions.appendChild(tableButton('Sửa', () => editTable(table)));
    actions.appendChild(tableButton(table.is_active ? 'Khóa bàn' : 'Mở bàn', () => toggleTable(table)));
    actions.appendChild(tableButton('Đổi QR', () => resetQr(table)));
    row.appendChild(actions); body.appendChild(row);
  }
  if (!tableRows.length) {
    const row = document.createElement('tr'), empty = tableCell('Chưa có bàn nào.');
    empty.colSpan = 6; empty.className = 'empty'; row.appendChild(empty); body.appendChild(row);
  }
}
async function addTable() {
  const table_name = prompt('Tên bàn (ví dụ Bàn 01):');
  if (!table_name?.trim()) return;
  const zone = prompt('Khu vực (có thể bỏ trống):', '') || null;
  const capacityText = prompt('Số chỗ (có thể bỏ trống):', '4');
  const capacity = capacityText ? Number(capacityText) : null;
  if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1)) return alert('Số chỗ không hợp lệ.');
  try { await api('POST', '/api/admin/tables', { table_name: table_name.trim(), zone, capacity }); await loadTables(); }
  catch (error) { alert(error.message); }
}
async function editTable(table) {
  const table_name = prompt('Tên bàn:', table.table_name);
  if (!table_name?.trim()) return;
  const zone = prompt('Khu vực:', table.zone || '') || null;
  const capacityText = prompt('Số chỗ:', String(table.capacity || ''));
  const capacity = capacityText ? Number(capacityText) : null;
  if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1)) return alert('Số chỗ không hợp lệ.');
  try { await api('PATCH', '/api/admin/tables/' + table.id, { table_name: table_name.trim(), zone, capacity }); await loadTables(); }
  catch (error) { alert(error.message); }
}
async function toggleTable(table) {
  try { await api('PATCH', '/api/admin/tables/' + table.id, { is_active: !table.is_active }); await loadTables(); }
  catch (error) { alert(error.message); }
}
async function resetQr(table) {
  if (!confirm('Đổi mã QR của ' + table.table_name + '? Mã QR cũ sẽ không còn sử dụng được.')) return;
  try {
    const updated = await api('POST', '/api/admin/tables/' + table.id + '/reset-qr');
    await loadTables();
    showQr(updated);
  } catch (error) { alert(error.message); }
}
function showQr(table) {
  if (!table.qr_url) return alert('Chưa cấu hình CUSTOMER_BASE_URL trong Backend.');
  const box = $tables('#qr-box'); box.replaceChildren();
  $tables('#qr-title').textContent = 'QR ' + table.table_name;
  $tables('#qr-link').textContent = table.qr_url;
  if (typeof QRCode === 'undefined') return alert('Thư viện tạo QR chưa tải được. Kiểm tra kết nối Internet.');
  new QRCode(box, { text: table.qr_url, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });
  $tables('#qr-dialog').showModal();
}
$tables('#add-table').addEventListener('click', addTable);
$tables('#qr-close').addEventListener('click', () => $tables('#qr-dialog').close());
$tables('#qr-print').addEventListener('click', () => window.print());
loadTables();
