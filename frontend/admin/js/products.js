const $products = (selector) => document.querySelector(selector);
let productRows = [];
let categoryRows = [];

function productCell(value) {
  const td = document.createElement('td');
  td.textContent = value ?? '';
  return td;
}
function productButton(label, handler, ghost = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  if (ghost) button.className = 'ghost';
  button.addEventListener('click', handler);
  return button;
}
async function loadProducts() {
  try {
    [productRows, categoryRows] = await Promise.all([
      api('GET', '/api/admin/products'), api('GET', '/api/admin/categories')
    ]);
    renderProducts();
    $products('#product-message').textContent = '';
  } catch (error) {
    $products('#product-message').textContent = error.message;
  }
}
function renderProducts() {
  const body = $products('#products-body');
  body.replaceChildren();
  for (const product of productRows) {
    const row = document.createElement('tr');
    const imageCell = document.createElement('td');
    if (product.image_url) {
      const img = document.createElement('img');
      img.src = product.image_url; img.alt = product.name; img.loading = 'lazy';
      img.width = 56; img.height = 56; img.style.objectFit = 'cover';
      imageCell.appendChild(img);
    } else imageCell.textContent = '—';
    const variants = (product.product_variants || []).map((v) =>
      v.name + ': ' + Number(v.price).toLocaleString('vi-VN') + 'đ' + (v.is_active ? '' : ' (ẩn)')
    ).join(' · ');
    row.append(
      imageCell,
      productCell(product.name),
      productCell(product.categories?.name || '—'),
      productCell(variants || 'Chưa có size'),
      productCell(product.is_active ? (product.is_available ? 'Đang bán' : 'Hết món') : 'Đã ẩn')
    );
    const actions = document.createElement('td');
    actions.appendChild(productButton(product.is_available ? 'Đánh dấu hết' : 'Mở bán', () => toggleAvailability(product)));
    actions.appendChild(productButton('Thêm size', () => addVariant(product), true));
    actions.appendChild(productButton('Sửa tên', () => renameProduct(product), true));
    actions.appendChild(productButton('Ẩn món', () => disableProduct(product), true));
    row.appendChild(actions);
    body.appendChild(row);
  }
  if (!productRows.length) {
    const row = document.createElement('tr'), empty = productCell('Chưa có món nào.');
    empty.colSpan = 6; empty.className = 'empty'; row.appendChild(empty); body.appendChild(row);
  }
}
async function addCategory() {
  const name = prompt('Tên danh mục mới:');
  if (!name?.trim()) return;
  try {
    await api('POST', '/api/admin/categories', { name: name.trim() });
    await loadProducts();
  } catch (error) { alert(error.message); }
}
async function addProduct() {
  if (!categoryRows.length) return alert('Hãy tạo danh mục trước.');
  const name = prompt('Tên món:');
  if (!name?.trim()) return;
  const price = Number(prompt('Giá size mặc định (VNĐ):', '30000'));
  if (!Number.isSafeInteger(price) || price <= 0) return alert('Giá phải là số nguyên dương.');
  const categoryText = categoryRows.map((c, i) => (i + 1) + '. ' + c.name).join('\n');
  const choice = Number(prompt('Chọn số danh mục:\n' + categoryText, '1'));
  const category = categoryRows[choice - 1];
  if (!category) return alert('Danh mục không hợp lệ.');
  const image = prompt('URL ảnh món (có thể bỏ trống):', '') || '';
  try {
    await api('POST', '/api/admin/products', {
      name: name.trim(), category_id: category.id, image_url: image,
      is_available: true, variants: [{ name: 'Mặc định', price }]
    });
    await loadProducts();
  } catch (error) { alert(error.message); }
}
async function toggleAvailability(product) {
  try {
    await api('PATCH', '/api/admin/products/' + product.id, { is_available: !product.is_available });
    await loadProducts();
  } catch (error) { alert(error.message); }
}
async function renameProduct(product) {
  const name = prompt('Tên món mới:', product.name);
  if (!name?.trim()) return;
  try {
    await api('PATCH', '/api/admin/products/' + product.id, { name: name.trim() });
    await loadProducts();
  } catch (error) { alert(error.message); }
}
async function addVariant(product) {
  const name = prompt('Tên size mới (ví dụ S, M, L):');
  if (!name?.trim()) return;
  const price = Number(prompt('Giá size (VNĐ):', '35000'));
  if (!Number.isSafeInteger(price) || price <= 0) return alert('Giá phải là số nguyên dương.');
  try {
    await api('POST', '/api/admin/products/' + product.id + '/variants', { name: name.trim(), price });
    await loadProducts();
  } catch (error) { alert(error.message); }
}
async function disableProduct(product) {
  if (!confirm('Ẩn món "' + product.name + '" khỏi thực đơn khách?')) return;
  try {
    await api('DELETE', '/api/admin/products/' + product.id);
    await loadProducts();
  } catch (error) { alert(error.message); }
}
$products('#add-category').addEventListener('click', addCategory);
$products('#add-product').addEventListener('click', addProduct);
loadProducts();
