import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { supabaseAdmin as supabase } from '../config/supabase.js';
import { env } from '../config/env.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = Router();
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
const fail = (res, status, error, message) => res.status(status).json({ success: false, error, message });
router.use(authenticate, requireRole('OWNER'));

const categorySchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().max(500).optional().nullable(),
  sort_order: z.number().int().min(0).default(0),
  is_active: z.boolean().default(true)
});
const variantSchema = z.object({
  name: z.string().trim().min(1).max(50),
  price: z.number().int().positive(),
  sort_order: z.number().int().min(0).default(0),
  is_active: z.boolean().default(true)
});
const productSchema = z.object({
  category_id: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1).max(150),
  description: z.string().max(1000).optional().nullable(),
  image_url: z.string().url().optional().or(z.literal('')).nullable(),
  is_available: z.boolean().default(true),
  sort_order: z.number().int().min(0).default(0),
  variants: z.array(variantSchema).min(1).max(20)
});

router.get('/categories', async (_req, res) => {
  const { data, error } = await supabase.from('categories').select('*').order('sort_order').order('name');
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được danh mục');
  return ok(res, data || []);
});
router.post('/categories', async (req, res) => {
  const p = categorySchema.safeParse(req.body);
  if (!p.success) return fail(res, 400, 'VALIDATION_ERROR', p.error.issues[0].message);
  const { data, error } = await supabase.from('categories').insert(p.data).select().single();
  if (error) return fail(res, 400, 'CATEGORY_CREATE_FAILED', 'Không thể tạo danh mục');
  return ok(res, data, 201);
});
router.patch('/categories/:id', async (req, res) => {
  const p = categorySchema.partial().safeParse(req.body);
  if (!p.success || !Object.keys(p.data).length) return fail(res, 400, 'VALIDATION_ERROR', 'Dữ liệu danh mục không hợp lệ');
  const { data, error } = await supabase.from('categories').update(p.data).eq('id', req.params.id).select().maybeSingle();
  if (error) return fail(res, 400, 'CATEGORY_UPDATE_FAILED', 'Không thể cập nhật danh mục');
  if (!data) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy danh mục');
  return ok(res, data);
});

router.get('/products', async (_req, res) => {
  const { data, error } = await supabase.from('products').select('id,category_id,name,description,image_url,is_available,is_active,sort_order,categories(name),product_variants(id,name,price,is_active,sort_order)').order('sort_order');
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được món');
  return ok(res, data || []);
});
router.post('/products', async (req, res) => {
  const p = productSchema.safeParse(req.body);
  if (!p.success) return fail(res, 400, 'VALIDATION_ERROR', p.error.issues[0].message);
  const { variants, ...product } = p.data;
  const { data: created, error } = await supabase.from('products').insert(product).select().single();
  if (error) return fail(res, 400, 'PRODUCT_CREATE_FAILED', 'Không thể tạo món');
  const rows = variants.map((v) => ({ ...v, product_id: created.id }));
  const { data: createdVariants, error: variantError } = await supabase.from('product_variants').insert(rows).select();
  if (variantError) {
    await supabase.from('products').delete().eq('id', created.id);
    return fail(res, 400, 'VARIANT_CREATE_FAILED', 'Không thể tạo size; món vừa tạo đã được hoàn tác');
  }
  return ok(res, { ...created, variants: createdVariants }, 201);
});
router.patch('/products/:id', async (req, res) => {
  const p = productSchema.omit({ variants: true }).partial().safeParse(req.body);
  if (!p.success || !Object.keys(p.data).length) return fail(res, 400, 'VALIDATION_ERROR', 'Dữ liệu món không hợp lệ');
  const { data, error } = await supabase.from('products').update(p.data).eq('id', req.params.id).select().maybeSingle();
  if (error) return fail(res, 400, 'PRODUCT_UPDATE_FAILED', 'Không thể cập nhật món');
  if (!data) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy món');
  return ok(res, data);
});
router.post('/products/:id/variants', async (req, res) => {
  const p = variantSchema.safeParse(req.body);
  if (!p.success) return fail(res, 400, 'VALIDATION_ERROR', p.error.issues[0].message);
  const { data: product } = await supabase.from('products').select('id').eq('id', req.params.id).maybeSingle();
  if (!product) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy món');
  const { data, error } = await supabase.from('product_variants').insert({ ...p.data, product_id: product.id }).select().single();
  if (error) return fail(res, 400, 'VARIANT_CREATE_FAILED', 'Không thể thêm size; tên size có thể đã tồn tại');
  return ok(res, data, 201);
});
router.patch('/variants/:id', async (req, res) => {
  const p = variantSchema.partial().safeParse(req.body);
  if (!p.success || !Object.keys(p.data).length) return fail(res, 400, 'VALIDATION_ERROR', 'Dữ liệu size không hợp lệ');
  const { data, error } = await supabase.from('product_variants').update(p.data).eq('id', req.params.id).select().maybeSingle();
  if (error) return fail(res, 400, 'VARIANT_UPDATE_FAILED', 'Không thể cập nhật size');
  if (!data) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy size');
  return ok(res, data);
});
router.delete('/variants/:id', async (req, res) => {
  const { data: variant, error: readError } = await supabase.from('product_variants').select('id,product_id').eq('id', req.params.id).maybeSingle();
  if (readError || !variant) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy size');
  const { count, error: countError } = await supabase.from('product_variants').select('id', { count: 'exact', head: true }).eq('product_id', variant.product_id).eq('is_active', true);
  if (countError) return fail(res, 500, 'DB_ERROR', 'Không kiểm tra được size');
  if (count <= 1) return fail(res, 409, 'LAST_VARIANT', 'Món phải còn ít nhất một size đang hoạt động');
  const { error } = await supabase.from('product_variants').update({ is_active: false }).eq('id', req.params.id);
  if (error) return fail(res, 400, 'VARIANT_DELETE_FAILED', 'Không thể ẩn size');
  return ok(res, null);
});
router.delete('/products/:id', async (req, res) => {
  const { error } = await supabase.from('products').update({ is_active: false, is_available: false }).eq('id', req.params.id);
  if (error) return fail(res, 400, 'PRODUCT_DISABLE_FAILED', 'Không thể ẩn món');
  return ok(res, null);
});

const tableSchema = z.object({
  table_name: z.string().trim().min(1).max(50),
  zone: z.string().max(100).optional().nullable(),
  capacity: z.number().int().positive().optional().nullable(),
  is_active: z.boolean().default(true)
});
function tableLink(token) {
  return env.CUSTOMER_BASE_URL ? env.CUSTOMER_BASE_URL + '?t=' + encodeURIComponent(token) : null;
}
router.get('/tables', async (_req, res) => {
  const { data, error } = await supabase.from('dining_tables').select('id,table_name,qr_token,zone,capacity,is_active,status,created_at').order('table_name');
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được bàn');
  return ok(res, (data || []).map((t) => ({ ...t, qr_url: tableLink(t.qr_token) })));
});
router.post('/tables', async (req, res) => {
  const p = tableSchema.safeParse(req.body);
  if (!p.success) return fail(res, 400, 'VALIDATION_ERROR', p.error.issues[0].message);
  const { data, error } = await supabase.from('dining_tables').insert(p.data).select().single();
  if (error) return fail(res, 400, 'TABLE_CREATE_FAILED', 'Không thể tạo bàn; kiểm tra tên bàn có bị trùng không');
  return ok(res, { ...data, qr_url: tableLink(data.qr_token) }, 201);
});
router.patch('/tables/:id', async (req, res) => {
  const p = tableSchema.partial().safeParse(req.body);
  if (!p.success || !Object.keys(p.data).length) return fail(res, 400, 'VALIDATION_ERROR', 'Dữ liệu bàn không hợp lệ');
  const { data, error } = await supabase.from('dining_tables').update(p.data).eq('id', req.params.id).select().maybeSingle();
  if (error) return fail(res, 400, 'TABLE_UPDATE_FAILED', 'Không thể cập nhật bàn');
  if (!data) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy bàn');
  return ok(res, { ...data, qr_url: tableLink(data.qr_token) });
});
router.post('/tables/:id/reset-qr', async (req, res) => {
  const token = randomBytes(16).toString('hex');
  const { data, error } = await supabase.from('dining_tables').update({ qr_token: token }).eq('id', req.params.id).select('id,table_name,qr_token').maybeSingle();
  if (error) return fail(res, 400, 'QR_RESET_FAILED', 'Không thể đổi mã QR');
  if (!data) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy bàn');
  await supabase.from('audit_logs').insert({ actor_id: req.user.id, action: 'reset_qr', target_id: data.id, note: 'Đổi mã QR bàn ' + data.table_name });
  return ok(res, { ...data, qr_url: tableLink(data.qr_token) });
});

router.get('/staff', async (_req, res) => {
  const { data, error } = await supabase.from('profiles').select('id,full_name,phone,role,is_active,created_at').order('created_at');
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được nhân viên');
  const users = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const emails = new Map((users.data?.users || []).map((u) => [u.id, u.email]));
  return ok(res, (data || []).map((p) => ({ ...p, email: emails.get(p.id) || '' })));
});
router.post('/staff', async (req, res) => {
  const p = z.object({ email: z.string().email(), password: z.string().min(10), full_name: z.string().trim().min(1).max(120), phone: z.string().max(30).optional().nullable(), role: z.enum(['STAFF','OWNER']).default('STAFF') }).safeParse(req.body);
  if (!p.success) return fail(res, 400, 'VALIDATION_ERROR', p.error.issues[0].message);
  const { data: authData, error: authError } = await supabase.auth.admin.createUser({ email: p.data.email, password: p.data.password, email_confirm: true });
  if (authError) return fail(res, 400, 'STAFF_CREATE_FAILED', 'Không thể tạo tài khoản; email có thể đã tồn tại');
  const { password, email, ...profile } = p.data;
  const { data, error } = await supabase.from('profiles').insert({ id: authData.user.id, ...profile }).select('id,full_name,phone,role,is_active').single();
  if (error) {
    await supabase.auth.admin.deleteUser(authData.user.id);
    return fail(res, 400, 'PROFILE_CREATE_FAILED', 'Không thể tạo hồ sơ nhân viên');
  }
  return ok(res, { ...data, email: authData.user.email }, 201);
});
router.patch('/staff/:id', async (req, res) => {
  const p = z.object({ full_name: z.string().trim().min(1).max(120), phone: z.string().max(30).nullable(), role: z.enum(['STAFF','OWNER']), is_active: z.boolean() }).partial().safeParse(req.body);
  if (!p.success || !Object.keys(p.data).length) return fail(res, 400, 'VALIDATION_ERROR', 'Dữ liệu nhân viên không hợp lệ');
  const { data, error } = await supabase.from('profiles').update(p.data).eq('id', req.params.id).select('id,full_name,phone,role,is_active').maybeSingle();
  if (error) return fail(res, 409, 'STAFF_UPDATE_FAILED', 'Không thể cập nhật nhân viên; có thể đang bảo vệ OWNER cuối cùng');
  if (!data) return fail(res, 404, 'NOT_FOUND', 'Không tìm thấy nhân viên');
  return ok(res, data);
});
router.put('/staff/:id/password', async (req, res) => {
  const p = z.object({ password: z.string().min(10).max(200) }).safeParse(req.body);
  if (!p.success) return fail(res, 400, 'VALIDATION_ERROR', 'Mật khẩu phải có ít nhất 10 ký tự');
  const { data, error } = await supabase.auth.admin.updateUserById(req.params.id, { password: p.data.password });
  if (error || !data.user) return fail(res, 400, 'PASSWORD_RESET_FAILED', 'Không thể đặt lại mật khẩu');
  return ok(res, { id: data.user.id }, 'Đã đặt lại mật khẩu');
});
router.put('/settings', async (req, res) => {
  const p = z.object({
    restaurant_info: z.object({ name: z.string().max(120), address: z.string().max(250), phone: z.string().max(30), logo_url: z.string().url().or(z.literal('')).optional() }),
    bank_info: z.object({ bank_name: z.string().max(120), account_number: z.string().max(50), account_holder: z.string().max(120), qr_image_url: z.string().url().or(z.literal('')).optional() })
  }).safeParse(req.body);
  if (!p.success) return fail(res, 400, 'VALIDATION_ERROR', p.error.issues[0].message);
  const rows = Object.entries(p.data).map(([key, value]) => ({ key, value }));
  const { data, error } = await supabase.from('settings').upsert(rows, { onConflict: 'key' }).select();
  if (error) return fail(res, 400, 'SETTINGS_SAVE_FAILED', 'Không thể lưu cấu hình');
  return ok(res, Object.fromEntries(data.map((x) => [x.key, x.value])));
});

export default router;
