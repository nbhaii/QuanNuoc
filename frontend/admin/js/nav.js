const navLinks = {
  dashboard: 'Doanh thu', orders: 'Đơn hàng', products: 'Thực đơn',
  tables: 'Bàn và QR', staff: 'Nhân viên', settings: 'Cấu hình'
};
(async () => {
  const token = sessionStorage.getItem('access_token');
  if (!token) { location.replace('index.html'); return; }
  try {
    const user = await api('GET', '/api/auth/me');
    sessionStorage.setItem('admin_user', JSON.stringify(user));
    if (user.role !== 'OWNER' && document.body.dataset.page !== 'orders') {
      location.replace('orders.html');
      return;
    }
    const nav = document.querySelector('#nav');
    const keys = user.role === 'OWNER' ? Object.keys(navLinks) : ['orders'];
    nav.innerHTML = keys.map((key) =>
      `<a href="${key}.html"${document.body.dataset.page === key ? ' aria-current="page"' : ''}>${navLinks[key]}</a>`
    ).join('') + '<button type="button" id="logout">Đăng xuất</button>';
    document.querySelector('#logout').addEventListener('click', async () => {
      try { await api('POST', '/api/auth/logout'); } catch {}
      sessionStorage.removeItem('access_token');
      sessionStorage.removeItem('admin_user');
      location.replace('index.html');
    });
  } catch {
    sessionStorage.removeItem('access_token');
    location.replace('index.html');
  }
})();
