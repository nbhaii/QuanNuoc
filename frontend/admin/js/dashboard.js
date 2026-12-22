// Giả định: api(), API_BASE, getAccessToken() có sẵn trong shared/js/api.js.
const $ = (id) => document.getElementById(id);
const vnd = (n) => Number(n).toLocaleString('vi-VN') + 'đ';
const todayVN = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

let chart = null;
let mode = { type: 'range', range: '7d' }; // hoặc { type: 'custom', from, to }

function qs() {
  return mode.type === 'range'
    ? `range=${mode.range}`
    : `from=${mode.from}&to=${mode.to}&group=day`;
}

async function loadSummary() {
  // Thẻ tổng quan: "hôm nay" khi chọn nhanh, còn lại theo khoảng tùy chọn
  const q = mode.type === 'custom' ? `?from=${mode.from}&to=${mode.to}` : '';
  const s = await api('GET', `/api/admin/dashboard/summary${q}`);
  $('c-revenue').textContent = vnd(s.revenue);
  $('c-total').textContent = s.total_orders;
  $('c-processing').textContent = s.processing;
  $('c-completed').textContent = s.completed;
  $('c-cancelled').textContent = s.cancelled;
  $('c-items').textContent = s.items_sold;
}

function label(bucket, group) {
  const [y, m, d] = bucket.split('-');
  if (group === 'month') return `${m}/${y}`;
  if (group === 'week') return `Tuần ${d}/${m}`;
  return `${d}/${m}`;
}

async function loadChart() {
  const r = await api('GET', `/api/admin/dashboard/revenue?${qs()}`);
  const labels = r.series.map((x) => label(x.bucket, r.group));
  const values = r.series.map((x) => Number(x.revenue));

  if (chart) chart.destroy();
  chart = new Chart($('revenue-chart'), {
    type: 'bar',
    data: { labels, datasets: [{ label: 'Doanh thu (đ)', data: values, backgroundColor: '#2563eb' }] },
    options: {
      responsive: true,
      plugins: { tooltip: { callbacks: { label: (c) => vnd(c.parsed.y) } } },
      scales: { y: { beginAtZero: true, ticks: { callback: (v) => v.toLocaleString('vi-VN') } } },
    },
  });
}

async function refresh() {
  try { await Promise.all([loadSummary(), loadChart()]); }
  catch (e) { alert(e.message); }
}

document.querySelectorAll('[data-range]').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('[data-range]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    mode = { type: 'range', range: b.dataset.range };
    refresh();
  })
);

$('d-apply').addEventListener('click', () => {
  const from = $('d-from').value, to = $('d-to').value;
  if (!from || !to || from > to) return alert('Khoảng ngày không hợp lệ');
  document.querySelectorAll('[data-range]').forEach((x) => x.classList.remove('active'));
  mode = { type: 'custom', from, to };
  refresh();
});

async function download(path, filename) {
  const res = await fetch(`${API_BASE}${path}`, { headers: { Authorization: `Bearer ${getAccessToken()}` } });
  if (!res.ok) return alert('Xuất file thất bại');
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

function exportRange() {
  return mode.type === 'custom' ? [mode.from, mode.to] : [todayVN(), todayVN()];
}
$('x-orders').addEventListener('click', () => {
  const [f, t] = exportRange();
  download(`/api/admin/dashboard/export/orders.csv?from=${f}&to=${t}`, `orders_${f}_${t}.csv`);
});
$('x-revenue').addEventListener('click', () => {
  const [f, t] = exportRange();
  download(`/api/admin/dashboard/export/revenue.csv?from=${f}&to=${t}`, `revenue_${f}_${t}.csv`);
});

refresh();
