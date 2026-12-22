// Goi API cho trang admin. Can nap config.js truoc.
const getAccessToken = () => sessionStorage.getItem('access_token');

async function api(method, url, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (getAccessToken()) headers.Authorization = `Bearer ${getAccessToken()}`;
  const res = await fetch(window.API_BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.message || 'Không kết nối được máy chủ');
  return json.data;
}
