const takeaway = document.body.dataset.mode === 'takeaway';
const token = new URLSearchParams(location.search).get('t');
let sid = store.get('session_id');
if (!sid) { sid = uuid(); store.set('session_id', sid); }
const cartKey = 'cart_' + sid;
let cart = store.get(cartKey, []), products = [], category = '', sending = false;
const chosen = {}; // product_id -> variant_id đang chọn

const save = () => store.set(cartKey, cart);
function findVariant(id) {
  for (const p of products) {
    const v = p.variants.find(x => x.id === id);
    if (v && p.is_available) return { p, v };
  }
}

function renderMenu() {
  const q = $('#search').value.trim().toLocaleLowerCase('vi');
  const list = products.filter(p => (!category || p.category_id === category) && p.name.toLocaleLowerCase('vi').includes(q));
  $('#menu').innerHTML = list.map(p => {
    const vs = p.variants, sel = vs.length === 1 ? vs[0].id : chosen[p.id];
    return `<article class="dish ${p.is_available ? '' : 'off'}">
      ${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">` : '<div class="noimg"></div>'}
      <div><h3>${esc(p.name)}</h3><p>${esc(p.description)}</p>
      <b>${vs.length > 1 ? 'từ ' : ''}${money(p.price_from)}</b>
      ${!p.is_available ? '<span class="soldout">Hết món</span>' : `
        <div class="row">${vs.length > 1 ? vs.map(v => `<button class="size" data-size="${v.id}" data-p="${p.id}" aria-pressed="${sel === v.id}">${esc(v.name)} ${money(v.price)}</button>`).join('') : ''}
        <button class="add" data-add="${p.id}">Thêm</button></div>`}
      </div></article>`;
  }).join('') || '<p class="state">Không có món phù hợp.</p>';
}

function renderCart() {
  let total = 0, count = 0;
  $('#lines').innerHTML = cart.map((l, i) => {
    const f = findVariant(l.variant_id);
    if (f) { total += f.v.price * l.quantity; count += l.quantity; }
    return `<div class="line"><div><b>${esc(l.name)}</b> (${esc(l.size)})
        <br>${f ? money(f.v.price) : '<span class="soldout">Không còn bán, hãy xóa món này</span>'}</div>
      <div class="qty"><button data-qty="-1" data-i="${i}" aria-label="Bớt">−</button><span>${l.quantity}</span><button data-qty="1" data-i="${i}" aria-label="Thêm">+</button><button data-del="${i}">Xóa</button></div>
      <input data-note="${i}" value="${esc(l.note)}" maxlength="200" placeholder="Ghi chú, ví dụ: ít hành" aria-label="Ghi chú món"></div>`;
  }).join('') || '<p class="state">Giỏ hàng đang trống.</p>';
  $('#total').textContent = money(total);
  $('#openCart').textContent = count ? `Xem giỏ (${count}) · ${money(total)}` : 'Giỏ hàng trống';
  $('#openCart').disabled = !cart.length;
}

$('#menu').addEventListener('click', e => {
  const d = e.target.dataset;
  if (d.size) { chosen[d.p] = d.size; return renderMenu(); }
  if (!d.add) return;
  const p = products.find(x => x.id === d.add);
  const id = p.variants.length === 1 ? p.variants[0].id : chosen[p.id];
  if (!id) return alert('Vui lòng chọn size trước.');
  const line = cart.find(l => l.variant_id === id && !l.note);
  if (line) line.quantity++;
  else cart.push({ variant_id: id, name: p.name, size: p.variants.find(v => v.id === id).name, quantity: 1, note: '' });
  save(); renderCart();
});
$('#lines').addEventListener('click', e => {
  const d = e.target.dataset;
  if (sending) return;
  if (d.qty) { const l = cart[d.i]; l.quantity = Math.max(1, l.quantity + Number(d.qty)); }
  else if (d.del !== undefined) cart.splice(d.del, 1);
  else return;
  save(); renderCart();
});
$('#lines').addEventListener('input', e => {
  if (e.target.dataset.note !== undefined) { cart[e.target.dataset.note].note = e.target.value; save(); }
});
$('#cats').addEventListener('click', e => {
  if (e.target.dataset.cat === undefined) return;
  category = e.target.dataset.cat;
  for (const b of $('#cats').children) b.setAttribute('aria-pressed', b === e.target);
  renderMenu();
});
$('#search').addEventListener('input', renderMenu);
$('#openCart').addEventListener('click', () => $('#cart').showModal());
$('#closeCart').addEventListener('click', () => $('#cart').close());

async function loadMenu() {
  const [cats, prods] = await Promise.all([api('/api/categories'), api('/api/products')]);
  products = prods;
  $('#cats').innerHTML = [{ id: '', name: 'Tất cả' }, ...cats]
    .map(c => `<button data-cat="${c.id}" aria-pressed="${c.id === category}">${esc(c.name)}</button>`).join('');
  renderMenu(); renderCart();
}

$('#orderForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (sending || !cart.length) return;
  const f = new FormData(e.target), err = $('#error');
  const payload = {
    order_type: takeaway ? 'takeaway' : 'dine_in',
    ...(takeaway ? { customer_name: f.get('name').trim(), customer_phone: f.get('phone').trim() } : { qr_token: token }),
    note: f.get('note').trim(), payment_method: f.get('payment'), session_id: sid,
    items: cart.map(l => ({ variant_id: l.variant_id, quantity: l.quantity, note: l.note }))
  };
  if (takeaway && (!payload.customer_name || !/^0\d{9}$/.test(payload.customer_phone)))
    return err.textContent = 'Nhập họ tên và số điện thoại 10 số, bắt đầu bằng 0.';
  // Gửi lại cùng nội dung thì giữ nguyên client_request_id để không tạo đơn trùng
  const sig = JSON.stringify(payload);
  let pending = store.get('pending_order');
  if (pending?.sig !== sig) pending = { sig, id: uuid() };
  store.set('pending_order', pending);
  sending = true; err.textContent = ''; $('#submit').disabled = true; $('#submit').textContent = 'Đang gửi…';
  try {
    const data = await api('/api/orders', { method: 'POST', body: JSON.stringify({ ...payload, client_request_id: pending.id }) });
    cart = []; save(); store.set('pending_order', null);
    location.href = 'track.html?code=' + encodeURIComponent(data.order_code);
  } catch (ex) {
    // Lỗi 4xx: server chắc chắn chưa tạo đơn. Lỗi mạng, 429, 5xx: giữ id để gửi lại
    if (ex.status >= 400 && ex.status < 500 && ex.status !== 429) store.set('pending_order', null);
    const msg = ex.message;
    if (ex.code === 'PRODUCT_UNAVAILABLE' || msg.includes('PRODUCT_UNAVAILABLE')) await loadMenu().catch(() => {});
    err.textContent = msg;
  } finally {
    sending = false; $('#submit').disabled = false; $('#submit').textContent = 'Đặt món';
  }
});

(async function init() {
  try {
    if (!takeaway) {
      if (!token) throw new Error('Vui lòng quét mã QR trên bàn để gọi món.');
      const table = await api('/api/tables/qr/' + encodeURIComponent(token));
      $('#where').textContent = table.table_name;
    }
    await loadMenu();
    $('#openCart').hidden = false;
  } catch (ex) {
    $('#menu').innerHTML = `<div class="state"><p>${esc(ex.message)}</p>${!takeaway && ex.status === 404 ? '<p>Mã QR không còn hiệu lực. Hãy quét lại mã trên bàn.</p>' : ''}<p><a href="">Thử lại</a>${takeaway ? '' : ' hoặc <a href="takeaway.html">đặt mang về</a>'}</p></div>`;
  }
})();
