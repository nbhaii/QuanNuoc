const $ = (selector, root = document) => root.querySelector(selector);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
let staff = [];
window.CURRENT_USER_ID = null;

function notify(message, error = false) {
  const el = $('#staff-notice');
  el.textContent = message;
  el.classList.toggle('error', error);
}
function renderStaff() {
  $('#staff-body').innerHTML = staff.length ? staff.map(person => `
    <tr>
      <td><strong>${escapeHtml(person.full_name)}</strong><small class="muted block">${escapeHtml(person.phone || 'Chưa có số điện thoại')}</small></td>
      <td>${escapeHtml(person.email)}</td>
      <td>${person.role === 'OWNER' ? 'Chủ quán' : 'Nhân viên'}</td>
      <td><span class="status ${person.is_active ? 'active' : 'inactive'}">${person.is_active ? 'Đang hoạt động' : 'Đã khóa'}</span></td>
      <td class="actions">
        <button class="ghost" data-edit-staff="${person.id}">Sửa</button>
        <button class="ghost" data-toggle-staff="${person.id}" ${person.id === window.CURRENT_USER_ID ? 'disabled title="Không thể tự khóa tài khoản"' : ''}>${person.is_active ? 'Khóa' : 'Mở khóa'}</button>
        <button class="ghost" data-reset-staff-password="${person.id}" ${person.id === window.CURRENT_USER_ID ? 'disabled title="Dùng chức năng đổi mật khẩu cá nhân"' : ''}>Đặt lại MK</button>
      </td>
    </tr>`).join('') : '<tr><td colspan="5" class="empty">Chưa có nhân viên.</td></tr>';
}
async function loadStaff() {
  try {
    const me = await api('GET', '/api/auth/me');
    window.CURRENT_USER_ID = me.id;
    staff = await api('GET', '/api/admin/staff');
    renderStaff();
    notify('Đã tải danh sách tài khoản.');
  } catch (error) {
    $('#staff-body').innerHTML = '<tr><td colspan="5" class="empty">Không tải được danh sách.</td></tr>';
    notify(error.message + '. Trang này chỉ dành cho tài khoản OWNER.', true);
  }
}
function openEditor(person = null) {
  const form = $('#staff-form');
  form.reset();
  form.dataset.id = person?.id || '';
  form.elements.full_name.value = person?.full_name || '';
  form.elements.email.value = person?.email || '';
  form.elements.phone.value = person?.phone || '';
  form.elements.password.required = !person;
  form.elements.email.disabled = Boolean(person);
  form.elements.password.closest('label').hidden = Boolean(person);
  $('#staff-form-title').textContent = person ? 'Sửa thông tin nhân viên' : 'Tạo tài khoản nhân viên';
  $('#staff-role').value = person?.role || 'STAFF';
  $('#staff-role').disabled = !person || person.id === window.CURRENT_USER_ID;
  $('#staff-active').checked = person?.is_active ?? true;
  $('#staff-active-wrap').hidden = !person || person.id === window.CURRENT_USER_ID;
  $('#staff-editor').showModal();
}

$('#add-staff').addEventListener('click', () => openEditor());

$('#staff-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const body = {
    full_name: form.elements.full_name.value.trim(),
    phone: form.elements.phone.value.trim() || null,
  };
  try {
    if (form.dataset.id) {
      const isSelf = form.dataset.id === window.CURRENT_USER_ID;
      if (!isSelf) {
        body.role = $('#staff-role').value;
        body.is_active = $('#staff-active').checked;
      }
      await api('PATCH', '/api/admin/staff/' + form.dataset.id, body);
    } else {
      body.email = form.elements.email.value.trim();
      body.password = form.elements.password.value;
      await api('POST', '/api/admin/staff', body);
    }
    $('#staff-editor').close();
    notify(form.dataset.id ? 'Đã cập nhật nhân viên.' : 'Đã tạo tài khoản. Hãy gửi mật khẩu tạm cho nhân viên qua kênh riêng.');
    await loadStaff();
  } catch (error) { notify(error.message, true); }
});

$('#reset-password-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    await api('POST', '/api/admin/staff/' + form.dataset.id + '/reset-password', {
      password: form.elements.password.value,
    });
    $('#reset-password-dialog').close();
    form.reset();
    notify('Đã đặt lại mật khẩu. Hãy gửi mật khẩu mới qua kênh riêng.');
  } catch (error) { notify(error.message, true); }
});

document.addEventListener('click', async event => {
  const close = event.target.closest('[data-close]');
  if (close) { $('#' + close.dataset.close).close(); return; }

  const edit = event.target.closest('[data-edit-staff]');
  const toggle = event.target.closest('[data-toggle-staff]');
  const resetPassword = event.target.closest('[data-reset-staff-password]');

  if (resetPassword) {
    const person = staff.find(item => item.id === resetPassword.dataset.resetStaffPassword);
    if (person && person.id !== window.CURRENT_USER_ID) {
      $('#reset-password-form').dataset.id = person.id;
      $('#reset-password-title').textContent = 'Đặt lại mật khẩu — ' + person.full_name;
      $('#reset-password-form').reset();
      $('#reset-password-dialog').showModal();
    }
  }
  if (edit) {
    const person = staff.find(item => item.id === edit.dataset.editStaff);
    if (person) openEditor(person);
  }
  if (toggle) {
    const person = staff.find(item => item.id === toggle.dataset.toggleStaff);
    if (!person || person.id === window.CURRENT_USER_ID) return;
    const action = person.is_active ? 'khóa' : 'mở khóa';
    if (!confirm('Bạn có chắc muốn ' + action + ' tài khoản ' + person.full_name + '?')) return;
    try {
      await api('PATCH', '/api/admin/staff/' + person.id, { is_active: !person.is_active });
      notify('Đã ' + action + ' tài khoản.');
      await loadStaff();
    } catch (error) { notify(error.message, true); }
  }
});

loadStaff();
