const $ = (selector, root = document) => root.querySelector(selector);
const money = value => new Intl.NumberFormat('vi-VN').format(Number(value || 0)) + 'đ';
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
let menu = { categories: [], products: [], toppings: [] };

function notify(message, isError = false) {
  const el = $('#notice');
  el.textContent = message;
  el.classList.toggle('error', isError);
}
function categoryName(id) {
  return menu.categories.find(item => item.id === id)?.name || 'Chưa phân loại';
}
function renderCategories() {
  $('#categories-body').innerHTML = menu.categories.length ? menu.categories.map(item => `
    <tr>
      <td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.description || '—')}</td>
      <td>${item.sort_order}</td><td><span class="status ${item.is_active ? 'active' : 'inactive'}">${item.is_active ? 'Đang dùng' : 'Đã ẩn'}</span></td>
      <td class="actions"><button class="ghost" data-category-edit="${item.id}">Sửa</button>
      <button class="ghost" data-category-toggle="${item.id}">${item.is_active ? 'Ẩn' : 'Hiện'}</button></td>
    </tr>`).join('') : '<tr><td colspan="5" class="empty">Chưa có danh mục.</td></tr>';
}
function renderToppings() {
  $('#toppings-body').innerHTML = menu.toppings.length ? menu.toppings.map(t => `<tr><td>${escapeHtml(t.name)}</td><td>${money(t.price)}</td><td>${t.is_active ? 'Đang dùng' : 'Đã ẩn'}</td><td><button class="ghost" data-topping-toggle="${t.id}">${t.is_active ? 'Ẩn' : 'Hiện'}</button></td></tr>`).join('') : '<tr><td colspan="4" class="empty">Chưa có topping.</td></tr>';
}
function renderToppingOptions(selected = []) {
  $('#product-topping-options').innerHTML = menu.toppings.filter(t => t.is_active).map(t => `<label class="inline-check"><input type="checkbox" name="product_topping" value="${t.id}" ${selected.includes(t.id) ? 'checked' : ''}> ${escapeHtml(t.name)} (+${money(t.price)})</label>`).join('') || '<p class="muted">Chưa có topping đang hoạt động.</p>';
}
function renderProducts() {
  $('#product-count').textContent = menu.products.length + ' món';
  $('#products-body').innerHTML = menu.products.length ? menu.products.map(item => {
    const variants = (item.product_variants || []).map(v =>
      `<span class="price-chip">${escapeHtml(v.name)}: ${money(v.price)}${v.is_active ? '' : ' (đã ẩn)'}</span>`).join(' ');
    return `<tr>
      <td><strong>${escapeHtml(item.name)}</strong><small class="muted block">${escapeHtml(item.description || '')}</small></td>
      <td>${escapeHtml(categoryName(item.category_id))}</td><td class="variant-prices">${variants || '—'}</td>
      <td><span class="status ${item.is_available ? 'active' : 'inactive'}">${item.is_available ? 'Còn hàng' : 'Hết hàng'}</span></td>
      <td><span class="status ${item.is_active ? 'active' : 'inactive'}">${item.is_active ? 'Đang hiện' : 'Đã ẩn'}</span></td>
      <td class="actions"><button class="ghost" data-product-edit="${item.id}">Sửa</button>
      ${item.is_active ? `<button class="ghost danger-text" data-product-hide="${item.id}">Ẩn món</button>` : `<button class="ghost" data-product-toggle="${item.id}">Hiện món</button>`}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="6" class="empty">Chưa có sản phẩm.</td></tr>';
}
function renderCategoryOptions(selected = '') {
  $('#product-form [name="category_id"]').innerHTML = '<option value="">-- Chưa phân loại --</option>' +
    menu.categories.filter(item => item.is_active).map(item =>
      `<option value="${item.id}" ${item.id === selected ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('');
}
async function loadMenu() {
  try {
    menu = await api('GET', '/api/admin/menu');
    renderCategories();
    renderToppings();
    renderProducts();
  } catch (error) {
    notify(error.message + '. Hãy đăng nhập bằng tài khoản OWNER.', true);
    $('#categories-body').innerHTML = '<tr><td colspan="5" class="empty">Không tải được dữ liệu.</td></tr>';
    $('#products-body').innerHTML = '<tr><td colspan="6" class="empty">Không tải được dữ liệu.</td></tr>';
  }
}
function openCategory(item = null) {
  const form = $('#category-form');
  form.reset();
  form.dataset.id = item?.id || '';
  form.elements.name.value = item?.name || '';
  form.elements.description.value = item?.description || '';
  form.elements.sort_order.value = item?.sort_order ?? 0;
  $('#category-title').textContent = item ? 'Sửa danh mục' : 'Thêm danh mục';
  $('#category-dialog').showModal();
}
function addVariantRow(variant = {}) {
  const row = document.createElement('div');
  row.className = 'variant-row';
  if (variant.id) row.dataset.id = variant.id;
  row.innerHTML = `
    <label>Size<input name="variant_name" maxlength="40" required value="${escapeHtml(variant.name || '')}" placeholder="M / L"></label>
    <label>Giá (VNĐ)<input name="variant_price" type="number" min="1" step="1" required value="${variant.price ?? ''}" placeholder="30000"></label>
    <label class="inline-check"><input name="variant_active" type="checkbox" ${variant.is_active === false ? '' : 'checked'}> Hiện</label>
    <button type="button" class="ghost danger-text remove-variant" aria-label="Bỏ dòng size">Bỏ</button>`;
  $('#variant-editor').append(row);
}
function openProduct(item = null) {
  const form = $('#product-form');
  form.reset();
  form.dataset.id = item?.id || '';
  form.elements.name.value = item?.name || '';
  renderCategoryOptions(item?.category_id || '');
  form.elements.description.value = item?.description || '';
  form.elements.image_url.value = item?.image_url || '';
  form.elements.sort_order.value = item?.sort_order ?? 0;
  form.elements.is_available.checked = item?.is_available !== false;
  form.elements.allow_sugar_level.checked = item?.allow_sugar_level !== false;
  form.elements.allow_ice_level.checked = item?.allow_ice_level !== false;
  renderToppingOptions(item?.assigned_topping_ids || []);
  $('#product-title').textContent = item ? 'Sửa món' : 'Thêm món';
  $('#variant-editor').innerHTML = '';
  (item?.product_variants || []).forEach(variant => addVariantRow(variant));
  if (!item) addVariantRow({ name: 'M', price: '' });
  $('#product-dialog').showModal();
}
$('#add-category').addEventListener('click', () => openCategory());
$('#add-product').addEventListener('click', () => openProduct());
$('#add-variant').addEventListener('click', () => addVariantRow());
document.addEventListener('click', async event => {
  const close = event.target.closest('[data-close]');
  if (close) { $('#' + close.dataset.close).close(); return; }
  const editCategory = event.target.closest('[data-category-edit]');
  const toggleCategory = event.target.closest('[data-category-toggle]');
  const editProduct = event.target.closest('[data-product-edit]');
  const hideProduct = event.target.closest('[data-product-hide]');
  const showProduct = event.target.closest('[data-product-toggle]');
  const toggleTopping = event.target.closest('[data-topping-toggle]');
  const removeVariant = event.target.closest('.remove-variant');
  try {
    if (editCategory) openCategory(menu.categories.find(item => item.id === editCategory.dataset.categoryEdit));
    if (toggleCategory) {
      const item = menu.categories.find(row => row.id === toggleCategory.dataset.categoryToggle);
      await api('PATCH', '/api/admin/menu/categories/' + item.id, { is_active: !item.is_active });
      notify('Đã cập nhật trạng thái danh mục.');
      await loadMenu();
    }
    if (editProduct) openProduct(menu.products.find(item => item.id === editProduct.dataset.productEdit));
    if (toggleTopping) { const item = menu.toppings.find(t => t.id === toggleTopping.dataset.toppingToggle); await api('PATCH', '/api/admin/menu/toppings/' + item.id, { is_active: !item.is_active }); notify('Đã cập nhật topping.'); await loadMenu(); }
    if (showProduct) {
      await api('PATCH', '/api/admin/menu/products/' + showProduct.dataset.productToggle, { is_active: true });
      notify('Đã hiện món trong thực đơn.');
      await loadMenu();
    }
    if (hideProduct && confirm('Ẩn món này khỏi thực đơn khách hàng?')) {
      await api('POST', '/api/admin/menu/products/' + hideProduct.dataset.productHide + '/hide');
      notify('Đã ẩn món khỏi thực đơn.');
      await loadMenu();
    }
    if (removeVariant) {
      const row = removeVariant.closest('.variant-row');
      if (row.dataset.id) {
        row.querySelector('[name="variant_active"]').checked = false;
        removeVariant.textContent = 'Ẩn size';
      } else {
        row.remove();
      }
    }
  } catch (error) { notify(error.message, true); }
});
$('#category-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const body = {
    name: form.elements.name.value.trim(),
    description: form.elements.description.value.trim() || null,
    sort_order: Number(form.elements.sort_order.value || 0),
  };
  try {
    if (form.dataset.id) await api('PATCH', '/api/admin/menu/categories/' + form.dataset.id, body);
    else await api('POST', '/api/admin/menu/categories', body);
    $('#category-dialog').close();
    notify('Đã lưu danh mục.');
    await loadMenu();
  } catch (error) { notify(error.message, true); }
});
$('#product-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const body = {
    name: form.elements.name.value.trim(),
    category_id: form.elements.category_id.value || null,
    description: form.elements.description.value.trim() || null,
    image_url: form.elements.image_url.value.trim() || null,
    sort_order: Number(form.elements.sort_order.value || 0),
    is_available: form.elements.is_available.checked,
    allow_sugar_level: form.elements.allow_sugar_level.checked,
    allow_ice_level: form.elements.allow_ice_level.checked,
  };
  const rows = [...$('#variant-editor').querySelectorAll('.variant-row')];
  const variants = rows.map(row => ({
    id: row.dataset.id || null,
    name: row.querySelector('[name="variant_name"]').value.trim(),
    price: Number(row.querySelector('[name="variant_price"]').value),
    is_active: row.querySelector('[name="variant_active"]').checked,
  }));
  if (!variants.some(v => v.is_active) || variants.some(v => !v.name || !Number.isInteger(v.price) || v.price <= 0)) {
    notify('Mỗi món cần ít nhất một size có tên và giá lớn hơn 0.', true);
    return;
  }
  try {
    const selectedToppings = [...$('#product-topping-options').querySelectorAll('input:checked')].map(input => input.value);
    if (!form.dataset.id) {
      const created = await api('POST', '/api/admin/menu/products', { ...body, variants: variants.filter(v => v.is_active).map(({ name, price }) => ({ name, price })) });
      for (const toppingId of selectedToppings) await api('PUT', '/api/admin/menu/products/' + created.id + '/toppings/' + toppingId);
    } else {
      await api('PATCH', '/api/admin/menu/products/' + form.dataset.id, body);
      const existing = menu.products.find(p => p.id === form.dataset.id)?.assigned_topping_ids || [];
      for (const toppingId of selectedToppings.filter(id => !existing.includes(id))) await api('PUT', '/api/admin/menu/products/' + form.dataset.id + '/toppings/' + toppingId);
      for (const toppingId of existing.filter(id => !selectedToppings.includes(id))) await api('DELETE', '/api/admin/menu/products/' + form.dataset.id + '/toppings/' + toppingId);
      for (const variant of variants) {
        if (variant.id) {
          await api('PATCH', '/api/admin/menu/variants/' + variant.id, {
            name: variant.name, price: variant.price, is_active: variant.is_active,
          });
        } else if (variant.is_active) {
          await api('POST', '/api/admin/menu/products/' + form.dataset.id + '/variants', {
            name: variant.name, price: variant.price,
          });
        }
      }
    }
    $('#product-dialog').close();
    notify('Đã lưu món và size/giá.');
    await loadMenu();
  } catch (error) { notify(error.message + ' Nếu một size báo lỗi, hãy tải lại trang để kiểm tra dữ liệu đã lưu.', true); }
});

$('#topping-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    await api('POST', '/api/admin/menu/toppings', {
      name: form.elements.name.value.trim(),
      price: Number(form.elements.price.value),
    });
    form.reset();
    notify('Đã thêm topping.');
    await loadMenu();
  } catch (error) { notify(error.message, true); }
});

loadMenu();
