import { supabaseAdmin as supabase } from '../config/supabase.js';
import { ok, fail } from '../utils/response.js';

export async function categories(_req, res) {
  const { data, error } = await supabase.from('categories')
    .select('id, name, description, sort_order').eq('is_active', true).order('sort_order').order('name');
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được danh mục');
  return ok(res, data || []);
}
export async function products(_req, res) {
  const { data, error } = await supabase.from('products')
    .select('id, category_id, name, description, image_url, is_available, allow_sugar_level, allow_ice_level, sort_order, product_variants(id, name, price, is_active, sort_order), categories!left(is_active), product_toppings(is_active,toppings(id,name,price,is_active,sort_order))')
    .eq('is_active', true).order('sort_order').order('name');
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được thực đơn');
  const items = (data || []).filter((p) => p.category_id === null || p.categories?.is_active === true).map((p) => {
    const variants = (p.product_variants || []).filter((v) => v.is_active)
      .sort((a, b) => a.sort_order - b.sort_order).map(({ id, name, price }) => ({ id, name, price }));
    return { id: p.id, category_id: p.category_id, name: p.name, description: p.description, image_url: p.image_url,
      is_available: p.is_available && variants.length > 0, allow_sugar_level: p.allow_sugar_level !== false, allow_ice_level: p.allow_ice_level !== false,\n      toppings: (p.product_toppings || []).filter((x) => x.is_active && x.toppings?.is_active).map((x) => x.toppings).sort((a,b) => a.sort_order-b.sort_order).map(({id,name,price}) => ({id,name,price})), variants,
      price_from: variants.length ? Math.min(...variants.map((v) => Number(v.price))) : null };
  }).filter((p) => p.variants.length > 0);
  // The current customer UI expects the data payload to be an array.
  return ok(res, items);
}
export async function tableByQr(req, res) {
  const token = req.params.token;
  if (!/^[a-f0-9]{32}$/i.test(token)) return fail(res, 404, 'TABLE_NOT_FOUND', 'Mã QR không hợp lệ');
  const { data, error } = await supabase.from('dining_tables')
    .select('id, table_name, zone, capacity').eq('qr_token', token).eq('is_active', true).maybeSingle();
  if (error) return fail(res, 500, 'DB_ERROR', 'Không kiểm tra được mã bàn');
  if (!data) return fail(res, 404, 'TABLE_NOT_FOUND', 'Mã QR không còn hiệu lực');
  return ok(res, { table_id: data.id, table_name: data.table_name, zone: data.zone, capacity: data.capacity });
}
export async function publicSettings(_req, res) {
  const { data, error } = await supabase.from('settings').select('key, value').in('key', ['restaurant_info', 'bank_info']);
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được thông tin quán');
  const values = Object.fromEntries((data || []).map((x) => [x.key, x.value || {}]));
  const r = values.restaurant_info || {}, b = values.bank_info || {};
  return ok(res, {
    restaurant_info: { name: r.name || null, address: r.address || null, phone: r.phone || null, logo_url: r.logo_url || null },
    bank_info: { bank_name: b.bank_name || null, account_number: b.account_number || null, account_name: b.account_name || null, qr_image_url: b.qr_image_url || null },
  });
}
