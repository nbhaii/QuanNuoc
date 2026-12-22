const $staff = (selector) => document.querySelector(selector);
let staffRows = [];
function staffCell(value) { const td = document.createElement('td'); td.textContent = value ?? ''; return td; }
function staffButton(label, action) { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.addEventListener('click', action); return b; }
async function loadStaff() {
  try { staffRows = await api('GET', '/api/admin/staff'); renderStaff(); $staff('#staff-message').textContent = ''; }
  catch (error) { $staff('#staff-message').textContent = error.message; }
}
function renderStaff() {
  const body = $staff('#staff-body'); body.replaceChildren();
  for (const person of staffRows) {
    const row = document.createElement('tr');
    row.append(staffCell(person.full_name), staffCell(person.email), staffCell(person.role), staffCell(person.is_active ? 'Đang hoạt động' : 'Đã khóa'));
    const actions = document.createElement('td');
    actions.appendChild(staffButton('Đổi vai trò', () => changeRole(person)));
    actions.appendChild(staffButton(person.is_active ? 'Khóa' : 'Mở khóa', () => toggleActive(person)));
    actions.appendChild(staffButton('Đặt mật khẩu', () => resetPassword(person)));
    row.appendChild(actions); body.appendChild(row);
  }
  if (!staffRows.length) {
    const row = document.createElement('tr'), empty = staffCell('Chưa có nhân viên.');
    empty.colSpan = 5; empty.className = 'empty'; row.appendChild(empty); body.appendChild(row);
  }
}
async function addStaff() {
  const full_name = prompt('Họ tên nhân viên:');
  if (!full_name?.trim()) return;
  const email = prompt('Email đăng nhập:');
  if (!email?.trim()) return;
  const password = prompt('Mật khẩu tạm (ít nhất 10 ký tự):');
  if (!password) return;
  if (password.length < 10) return alert('Mật khẩu phải có ít nhất 10 ký tự.');
  try {
    await api('POST', '/api/admin/staff', { full_name: full_name.trim(), email: email.trim(), password, role: 'STAFF' });
    await loadStaff();
  } catch (error) { alert(error.message); }
}
async function changeRole(person) {
  const role = person.role === 'OWNER' ? 'STAFF' : 'OWNER';
  if (!confirm('Đổi vai trò ' + person.full_name + ' thành ' + role + '?')) return;
  try { await api('PATCH', '/api/admin/staff/' + person.id, { role }); await loadStaff(); }
  catch (error) { alert(error.message); }
}
async function toggleActive(person) {
  if (!confirm((person.is_active ? 'Khóa' : 'Mở khóa') + ' tài khoản ' + person.full_name + '?')) return;
  try { await api('PATCH', '/api/admin/staff/' + person.id, { is_active: !person.is_active }); await loadStaff(); }
  catch (error) { alert(error.message); }
}
async function resetPassword(person) {
  const password = prompt('Mật khẩu mới cho ' + person.full_name + ' (ít nhất 10 ký tự):');
  if (!password) return;
  if (password.length < 10) return alert('Mật khẩu phải có ít nhất 10 ký tự.');
  try { await api('PUT', '/api/admin/staff/' + person.id + '/password', { password }); alert('Đã cập nhật mật khẩu.'); }
  catch (error) { alert(error.message); }
}
$staff('#add-staff').addEventListener('click', addStaff);
loadStaff();
