$('#login').onsubmit = async e => {
  e.preventDefault();
  try {
    const data = await api('POST', '/api/auth/login', Object.fromEntries(new FormData(e.target)));
    sessionStorage.setItem('access_token', (data.session || data).access_token);
    location.href = 'orders.html'; // giai đoạn 3: lưu phiên, kiểm tra quyền
  } catch (err) { $('#msg').textContent = err.message; }
};
