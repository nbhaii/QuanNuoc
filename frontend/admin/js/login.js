const $ = (selector) => document.querySelector(selector);
$('#login').onsubmit = async (event) => {
  event.preventDefault();
  const button = $('#login button[type="submit"], #login button');
  button.disabled = true;
  $('#msg').textContent = '';
  try {
    const data = await api('POST', '/api/auth/login', Object.fromEntries(new FormData(event.currentTarget)));
    if (!data.session?.access_token || !data.user) throw new Error('Máy chủ trả về phiên đăng nhập không hợp lệ.');
    sessionStorage.setItem('access_token', data.session.access_token);
    sessionStorage.setItem('admin_user', JSON.stringify(data.user));
    location.href = data.user.role === 'OWNER' ? 'dashboard.html' : 'orders.html';
  } catch (error) {
    $('#msg').textContent = error.message;
  } finally {
    button.disabled = false;
  }
};
