const links = { dashboard: 'Doanh thu', orders: 'Đơn hàng', products: 'Thực đơn', tables: 'Bàn và QR', staff: 'Nhân viên', settings: 'Cấu hình' };
document.querySelector('#nav').innerHTML = Object.entries(links).map(([k, v]) =>
  `<a href="${k}.html"${document.body.dataset.page === k ? ' aria-current="page"' : ''}>${v}</a>`).join('');
