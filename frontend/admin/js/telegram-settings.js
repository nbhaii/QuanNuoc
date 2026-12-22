// Giả định: api(method, url, body) trả về data và ném lỗi nếu success=false.
const $ = (id) => document.getElementById(id);

function td(text) {
  const el = document.createElement('td');
  el.textContent = text ?? '';   // textContent => chống XSS
  return el;
}
function btn(label, onClick) {
  const b = document.createElement('button');
  b.textContent = label;
  b.addEventListener('click', onClick);
  const cell = document.createElement('td');
  cell.appendChild(b);
  return cell;
}

async function loadRecipients() {
  const list = await api('GET', '/api/admin/telegram/recipients');
  const body = $('tg-recipients');
  body.replaceChildren();
  list.forEach((r) => {
    const tr = document.createElement('tr');
    tr.append(td(r.name), td(r.chat_id));

    const toggleCell = document.createElement('td');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = r.is_active;
    cb.addEventListener('change', async () => {
      await api('PATCH', `/api/admin/telegram/recipients/${r.id}`, { is_active: cb.checked });
    });
    toggleCell.appendChild(cb);
    tr.append(toggleCell);

    const actions = document.createElement('td');
    const test = document.createElement('button');
    test.textContent = 'Gửi thử';
    test.onclick = () => runTest(r.chat_id);
    const del = document.createElement('button');
    del.textContent = 'Xóa';
    del.onclick = async () => {
      if (!confirm(`Xóa người nhận "${r.name}"?`)) return;
      await api('DELETE', `/api/admin/telegram/recipients/${r.id}`);
      loadRecipients();
    };
    actions.append(test, del);
    tr.append(actions);
    body.appendChild(tr);
  });
}

async function runTest(chatId) {
  try {
    const results = await api('POST', '/api/admin/telegram/test', chatId ? { chat_id: chatId } : {});
    alert(results.map((r) => `${r.chat_id}: ${r.ok ? 'OK' : 'LỖI - ' + r.error}`).join('\n'));
  } catch (e) {
    alert('Gửi thử thất bại: ' + e.message);
  }
}

async function loadLogs() {
  const status = $('tg-log-filter').value;
  const { items } = await api('GET', `/api/admin/telegram/logs?limit=30${status ? '&status=' + status : ''}`);
  const body = $('tg-logs');
  body.replaceChildren();
  items.forEach((l) => {
    const tr = document.createElement('tr');
    tr.append(
      td(new Date(l.created_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })),
      td(l.orders?.order_code || '-'),
      td(l.chat_id),
      td(l.status),
      td(l.error_message || ''),
      td(`${l.retry_count}/3`)
    );
    tr.append(
      l.status === 'failed'
        ? btn('Gửi lại', async () => {
            try { await api('POST', `/api/admin/telegram/retry/${l.id}`); } catch (e) { alert(e.message); }
            loadLogs();
          })
        : td('')
    );
    body.appendChild(tr);
  });
}

$('tg-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('POST', '/api/admin/telegram/recipients', {
      chat_id: $('tg-chat-id').value.trim(),
      name: $('tg-name').value.trim(),
    });
    e.target.reset();
    loadRecipients();
  } catch (err) { alert(err.message); }
});
$('tg-test-all').addEventListener('click', () => runTest(null));
$('tg-log-filter').addEventListener('change', loadLogs);

loadRecipients();
loadLogs();
