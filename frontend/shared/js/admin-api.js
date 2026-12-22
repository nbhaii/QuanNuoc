// API dùng chung cho trang quản trị. Nạp config.js trước file này.
const getAccessToken = () => sessionStorage.getItem('access_token');
const $ = (selector) => document.querySelector(selector);

async function api(method, url, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (getAccessToken()) headers.Authorization = `Bearer ${getAccessToken()}`;
  let response;
  try {
    response = await fetch(window.API_BASE + url, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    throw new Error('Không kết nối được máy chủ. Hãy kiểm tra mạng và API_BASE.');
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok || !json.success) {
    if (response.status === 401) sessionStorage.removeItem('access_token');
    throw Object.assign(new Error(json.message || 'Không kết nối được máy chủ'), { status: response.status, code: json.error });
  }
  return json.data;
}
