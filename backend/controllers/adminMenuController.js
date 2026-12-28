import { supabaseAdmin as supabase } from '../config/supabase.js';
import { ok, fail } from '../utils/response.js';
import {
  categoryCreateSchema, categoryUpdateSchema, productCreateSchema,
  productUpdateSchema, variantCreateSchema, variantUpdateSchema,
} from '../validators/menuSchemas.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parse(schema, body, res) {
  const result = schema.safeParse(body);
  if (!result.success) {
    return { error: fail(res, 400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ. Hãy kiểm tra tên, giá và các trường bắt buộc.') };
  }
  return { data: result.data };
}

function dbError(res, error, message = 'Không thể lưu dữ liệu') {
  if (error?.code === '23505') return fail(res, 409, 'DUPLICATE', 'Tên danh mục hoặc size đã tồn tại');
  if (error?.code === '23503') return fail(res, 400, 'INVALID_REFERENCE', 'Danh mục hoặc sản phẩm không tồn tại');
  console.error('Admin menu database error:', error?.message || error);
  return fail(res, 500, 'DB_ERROR', message);
}

async function audit(req, action, targetId, note) {
  const { error } = await supabase.from('audit_logs').insert({
    actor_id: req.user.id, action, target_id: targetId || null, note: note || null,
  });
  if (error) console.error('Menu audit log failed:', error.message);
}

export async function getMenu(_req, res) {
  const [{ data: categories, error: categoryError }, { data: products, error: productError }, { data: toppings, error: toppingError }] = await Promise.all([
    supabase.from('categories').select('id,name,description,sort_order,is_active,created_at')
      .order('sort_order').order('name'),
    supabase.from('products').select('id,category_id,name,description,image_url,is_available,allow_sugar_level,allow_ice_level,is_active,sort_order,created_at,product_variants(id,name,price,is_active,sort_order),product_toppings(topping_id,is_active)')
      .order('sort_order').order('name'),
    supabase.from('toppings').select('id,name,price,is_active,sort_order').order('sort_order').order('name'),
  ]);
  if (categoryError || productError || toppingError) return dbError(res, categoryError || productError || toppingError, 'Không tải được dữ liệu thực đơn');
  const items = (products || []).map((product) => ({
    ...product,
    product_variants: [...(product.product_variants || [])].sort((a, b) => a.sort_order - b.sort_order),
    assigned_topping_ids: (product.product_toppings || []).filter((x) => x.is_active).map((x) => x.topping_id),
  }));
  return ok(res, { categories: categories || [], products: items, toppings: toppings || [] });
}

export async function createCategory(req, res) {
  const parsed = parse(categoryCreateSchema, req.body, res);
  if (parsed.error) return parsed.error;
  const { data, error } = await supabase.from('categories').insert(parsed.data)
    .select('id,name,description,sort_order,is_active').single();
  if (error) return dbError(res, error, 'Không thêm được danh mục');
  await audit(req, 'menu.category.create', data.id, data.name);
  return ok(res, data, 'Đã thêm danh mục', 201);
}

export async function updateCategory(req, res) {
  if (!UUID.test(req.params.id)) return fail(res, 400, 'INVALID_ID', 'ID danh mục không hợp lệ');
  const parsed = parse(categoryUpdateSchema, req.body, res);
  if (parsed.error) return parsed.error;
  const { data, error } = await supabase.from('categories').update(parsed.data).eq('id', req.params.id)
    .select('id,name,description,sort_order,is_active').maybeSingle();
  if (error) return dbError(res, error, 'Không cập nhật được danh mục');
  if (!data) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy danh mục');
  await audit(req, 'menu.category.update', data.id, data.name);
  return ok(res, data, 'Đã cập nhật danh mục');
}

export async function createProduct(req, res) {
  const parsed = parse(productCreateSchema, req.body, res);
  if (parsed.error) return parsed.error;
  const { variants, ...productInput } = parsed.data;
  if (productInput.category_id) {
    const { data: category, error: categoryError } = await supabase.from('categories')
      .select('id,is_active').eq('id', productInput.category_id).maybeSingle();
    if (categoryError) return dbError(res, categoryError);
    if (!category?.is_active) return fail(res, 400, 'CATEGORY_INACTIVE', 'Hãy chọn danh mục đang hoạt động');
  }
  const { data: product, error } = await supabase.from('products').insert(productInput)
    .select('id,name,category_id').single();
  if (error) return dbError(res, error, 'Không thêm được món');
  const rows = variants.map((variant, index) => ({
    product_id: product.id, name: variant.name, price: variant.price,
    sort_order: variant.sort_order ?? index, is_active: true,
  }));
  const { error: variantError } = await supabase.from('product_variants').insert(rows);
  if (variantError) {
    // Sản phẩm mới chưa có đơn hàng: ẩn mềm để không xuất hiện ngoài menu.
    await supabase.from('products').update({ is_active: false, is_available: false }).eq('id', product.id);
    return dbError(res, variantError, 'Không lưu được size/giá; món mới đã được ẩn để tránh hiển thị thiếu dữ liệu');
  }
  await audit(req, 'menu.product.create', product.id, product.name);
  return ok(res, { id: product.id }, 'Đã thêm món', 201);
}

export async function updateProduct(req, res) {
  if (!UUID.test(req.params.id)) return fail(res, 400, 'INVALID_ID', 'ID món không hợp lệ');
  const parsed = parse(productUpdateSchema, req.body, res);
  if (parsed.error) return parsed.error;
  if (parsed.data.category_id) {
    const { data: category, error: categoryError } = await supabase.from('categories')
      .select('id,is_active').eq('id', parsed.data.category_id).maybeSingle();
    if (categoryError) return dbError(res, categoryError);
    if (!category?.is_active) return fail(res, 400, 'CATEGORY_INACTIVE', 'Hãy chọn danh mục đang hoạt động');
  }
  const { data, error } = await supabase.from('products').update(parsed.data).eq('id', req.params.id)
    .select('id,name,is_active,is_available').maybeSingle();
  if (error) return dbError(res, error, 'Không cập nhật được món');
  if (!data) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy món');
  await audit(req, 'menu.product.update', data.id, data.name);
  return ok(res, data, 'Đã cập nhật món');
}

export async function createVariant(req, res) {
  if (!UUID.test(req.params.productId)) return fail(res, 400, 'INVALID_ID', 'ID món không hợp lệ');
  const parsed = parse(variantCreateSchema, req.body, res);
  if (parsed.error) return parsed.error;
  const { data: product, error: productError } = await supabase.from('products').select('id')
    .eq('id', req.params.productId).maybeSingle();
  if (productError) return dbError(res, productError);
  if (!product) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy món');
  const { data, error } = await supabase.from('product_variants').insert({
    ...parsed.data, product_id: req.params.productId, is_active: true,
  }).select('id,name,price,is_active,sort_order').single();
  if (error) return dbError(res, error, 'Không thêm được size');
  await audit(req, 'menu.variant.create', data.id, data.name);
  return ok(res, data, 'Đã thêm size', 201);
}

export async function updateVariant(req, res) {
  if (!UUID.test(req.params.variantId)) return fail(res, 400, 'INVALID_ID', 'ID size không hợp lệ');
  const parsed = parse(variantUpdateSchema, req.body, res);
  if (parsed.error) return parsed.error;
  const { data, error } = await supabase.from('product_variants').update(parsed.data)
    .eq('id', req.params.variantId).select('id,product_id,name,price,is_active,sort_order').maybeSingle();
  if (error) return dbError(res, error, 'Không cập nhật được size');
  if (!data) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy size');
  await audit(req, 'menu.variant.update', data.id, data.name);
  return ok(res, data, 'Đã cập nhật size');
}

export async function hideProduct(req, res) {
  if (!UUID.test(req.params.id)) return fail(res, 400, 'INVALID_ID', 'ID món không hợp lệ');
  const { data, error } = await supabase.from('products').update({ is_active: false, is_available: false })
    .eq('id', req.params.id).select('id,name').maybeSingle();
  if (error) return dbError(res, error, 'Không ẩn được món');
  if (!data) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy món');
  await audit(req, 'menu.product.hide', data.id, data.name);
  return ok(res, data, 'Đã ẩn món khỏi thực đơn');
}


// Phase 2D — topping catalog and per-product assignment (OWNER-only routes).
export async function createTopping(req, res) {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const price = req.body?.price;
  const sort_order = req.body?.sort_order ?? 0;
  if (!name || name.length > 80 || !Number.isSafeInteger(price) || price < 0 ||
      !Number.isInteger(sort_order) || sort_order < 0 || sort_order > 100000) {
    return fail(res, 400, 'VALIDATION_ERROR', 'Tên topping, giá và thứ tự chưa hợp lệ');
  }
  const { data, error } = await supabase.from('toppings')
    .insert({ name, price, sort_order }).select('id,name,price,is_active,sort_order').single();
  if (error) return dbError(res, error, 'Không thêm được topping');
  await audit(req, 'menu.topping.create', data.id, data.name);
  return ok(res, data, 'Đã thêm topping', 201);
}

export async function updateTopping(req, res) {
  if (!UUID.test(req.params.toppingId)) return fail(res, 400, 'INVALID_ID', 'ID topping không hợp lệ');
  const body = req.body || {}, update = {};
  if (Object.hasOwn(body, 'name')) {
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 80)
      return fail(res, 400, 'VALIDATION_ERROR', 'Tên topping không hợp lệ');
    update.name = body.name.trim();
  }
  if (Object.hasOwn(body, 'price')) {
    if (!Number.isSafeInteger(body.price) || body.price < 0)
      return fail(res, 400, 'VALIDATION_ERROR', 'Giá topping phải là số nguyên không âm');
    update.price = body.price;
  }
  if (Object.hasOwn(body, 'is_active')) {
    if (typeof body.is_active !== 'boolean') return fail(res, 400, 'VALIDATION_ERROR', 'Trạng thái không hợp lệ');
    update.is_active = body.is_active;
  }
  if (Object.hasOwn(body, 'sort_order')) {
    if (!Number.isInteger(body.sort_order) || body.sort_order < 0 || body.sort_order > 100000)
      return fail(res, 400, 'VALIDATION_ERROR', 'Thứ tự không hợp lệ');
    update.sort_order = body.sort_order;
  }
  if (!Object.keys(update).length) return fail(res, 400, 'VALIDATION_ERROR', 'Không có trường cần cập nhật');
  const { data, error } = await supabase.from('toppings').update(update)
    .eq('id', req.params.toppingId).select('id,name,price,is_active,sort_order').maybeSingle();
  if (error) return dbError(res, error, 'Không cập nhật được topping');
  if (!data) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy topping');
  await audit(req, 'menu.topping.update', data.id, data.name);
  return ok(res, data, 'Đã cập nhật topping');
}

export async function assignTopping(req, res) {
  const { productId, toppingId } = req.params;
  if (!UUID.test(productId) || !UUID.test(toppingId))
    return fail(res, 400, 'INVALID_ID', 'ID món hoặc topping không hợp lệ');
  const { data: product, error: productError } = await supabase.from('products').select('id').eq('id', productId).maybeSingle();
  if (productError) return dbError(res, productError);
  if (!product) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy món');
  const { data: topping, error: toppingError } = await supabase.from('toppings').select('id,is_active').eq('id', toppingId).maybeSingle();
  if (toppingError) return dbError(res, toppingError);
  if (!topping?.is_active) return fail(res, 400, 'TOPPING_INACTIVE', 'Topping không tồn tại hoặc đang ẩn');
  const { error } = await supabase.from('product_toppings')
    .upsert({ product_id: productId, topping_id: toppingId, is_active: true }, { onConflict: 'product_id,topping_id' });
  if (error) return dbError(res, error, 'Không gán được topping cho món');
  await audit(req, 'menu.product.topping.assign', productId, toppingId);
  return ok(res, { product_id: productId, topping_id: toppingId }, 'Đã gán topping');
}

export async function unassignTopping(req, res) {
  const { productId, toppingId } = req.params;
  if (!UUID.test(productId) || !UUID.test(toppingId))
    return fail(res, 400, 'INVALID_ID', 'ID món hoặc topping không hợp lệ');
  const { error } = await supabase.from('product_toppings').update({ is_active: false })
    .eq('product_id', productId).eq('topping_id', toppingId);
  if (error) return dbError(res, error, 'Không bỏ gán được topping');
  await audit(req, 'menu.product.topping.unassign', productId, toppingId);
  return ok(res, { product_id: productId, topping_id: toppingId }, 'Đã bỏ topping khỏi món');
}
