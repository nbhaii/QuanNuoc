import { z } from 'zod';
import { supabaseAdmin as supabase } from '../config/supabase.js';
import { ok, fail } from '../utils/response.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const createSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(200),
  full_name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(30).nullable().optional(),
}).strict();
const updateSchema = z.object({
  full_name: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  role: z.enum(['OWNER', 'STAFF']).optional(),
  is_active: z.boolean().optional(),
}).strict().refine(value => Object.keys(value).length > 0, 'EMPTY_UPDATE');

function dbError(res, error, message) {
  if (error?.code === '23505') return fail(res, 409, 'DUPLICATE', 'Email hoặc hồ sơ đã tồn tại');
  console.error('Admin staff database error:', error?.message || error);
  return fail(res, 500, 'DB_ERROR', message);
}

async function audit(req, action, targetId, note) {
  const { error } = await supabase.from('audit_logs').insert({
    actor_id: req.user.id, action, target_id: targetId, note: note || null,
  });
  if (error) console.error('Staff audit log failed:', error.message);
}

export async function listStaff(_req, res) {
  const [{ data: profiles, error: profileError }, { data: authData, error: authError }] = await Promise.all([
    supabase.from('profiles')
      .select('id,full_name,phone,role,is_active,created_at,updated_at')
      .order('created_at', { ascending: true }),
    supabase.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);
  if (profileError || authError) {
    return dbError(res, profileError || authError, 'Không tải được danh sách nhân viên');
  }
  const emails = new Map((authData.users || []).map(user => [user.id, user.email || '']));
  return ok(res, (profiles || []).map(profile => ({ ...profile, email: emails.get(profile.id) || '' })));
}

export async function createStaff(req, res) {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Email, mật khẩu tạm và họ tên không hợp lệ');
  const { email, password, full_name, phone } = parsed.data;
  const { data: created, error: createError } = await supabase.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name },
  });
  if (createError || !created.user) {
    const duplicate = /already|registered|exists/i.test(createError?.message || '');
    return fail(res, duplicate ? 409 : 400, duplicate ? 'EMAIL_EXISTS' : 'AUTH_CREATE_FAILED',
      duplicate ? 'Email này đã có tài khoản' : 'Không tạo được tài khoản. Hãy kiểm tra email và mật khẩu.');
  }
  const { data: profile, error: profileError } = await supabase.from('profiles').insert({
    id: created.user.id, full_name, phone: phone || null, role: 'STAFF', is_active: true,
  }).select('id,full_name,phone,role,is_active,created_at').single();

  if (profileError) {
    const { error: rollbackError } = await supabase.auth.admin.deleteUser(created.user.id);
    if (rollbackError) console.error('Staff account rollback failed:', rollbackError.message);
    return dbError(res, profileError, 'Không tạo được hồ sơ nhân viên. Hệ thống đã thử hoàn tác tài khoản.');
  }
  await audit(req, 'staff.create', profile.id, profile.full_name);
  return ok(res, { ...profile, email: created.user.email || email }, 'Đã tạo tài khoản nhân viên', 201);
}

export async function updateStaff(req, res) {
  if (!UUID.test(req.params.id)) return fail(res, 400, 'INVALID_STAFF_ID', 'ID nhân viên không hợp lệ');
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Thông tin nhân viên không hợp lệ');

  const { data: current, error: currentError } = await supabase.from('profiles')
    .select('id,full_name,role,is_active').eq('id', req.params.id).maybeSingle();
  if (currentError) return dbError(res, currentError, 'Không kiểm tra được nhân viên');
  if (!current) return fail(res, 404, 'STAFF_NOT_FOUND', 'Không tìm thấy nhân viên');

  const changes = parsed.data;
  const changesOwnAccess = req.user.id === current.id
    && (changes.role !== undefined || changes.is_active === false);
  if (changesOwnAccess) {
    return fail(res, 409, 'SELF_ACCESS_CHANGE', 'Bạn không thể tự đổi vai trò hoặc tự khóa tài khoản của mình');
  }

  const removesOwner = current.role === 'OWNER' && current.is_active
    && (changes.role === 'STAFF' || changes.is_active === false);
  if (removesOwner) {
    const { count, error: countError } = await supabase.from('profiles')
      .select('id', { count: 'exact', head: true }).eq('role', 'OWNER').eq('is_active', true);
    if (countError) return dbError(res, countError, 'Không kiểm tra được số chủ quán đang hoạt động');
    if ((count || 0) <= 1) {
      return fail(res, 409, 'LAST_ACTIVE_OWNER', 'Không thể khóa hoặc hạ quyền chủ quán đang hoạt động cuối cùng');
    }
  }

  const { data, error } = await supabase.from('profiles').update(changes).eq('id', req.params.id)
    .select('id,full_name,phone,role,is_active,created_at,updated_at').maybeSingle();
  if (error) return dbError(res, error, 'Không cập nhật được nhân viên');
  if (!data) return fail(res, 404, 'STAFF_NOT_FOUND', 'Không tìm thấy nhân viên');
  await audit(req, 'staff.update', data.id,
    Object.keys(changes).sort().join(', ') + ': ' + data.full_name);
  return ok(res, data, 'Đã cập nhật nhân viên');
}

const passwordSchema = z.object({ password: z.string().min(8).max(200) }).strict();

export async function resetStaffPassword(req, res) {
  if (!UUID.test(req.params.id)) return fail(res, 400, 'INVALID_STAFF_ID', 'ID nhân viên không hợp lệ');
  if (req.user.id === req.params.id) {
    return fail(res, 409, 'SELF_PASSWORD_RESET', 'Không thể đặt lại mật khẩu của chính tài khoản đang đăng nhập tại đây');
  }
  const parsed = passwordSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Mật khẩu mới phải có ít nhất 8 ký tự');

  const { data: profile, error: profileError } = await supabase.from('profiles')
    .select('id,full_name').eq('id', req.params.id).maybeSingle();
  if (profileError) return dbError(res, profileError, 'Không kiểm tra được nhân viên');
  if (!profile) return fail(res, 404, 'STAFF_NOT_FOUND', 'Không tìm thấy nhân viên');

  const { error } = await supabase.auth.admin.updateUserById(req.params.id, {
    password: parsed.data.password,
  });
  if (error) {
    console.error('Staff password reset failed:', error.message);
    return fail(res, 400, 'PASSWORD_RESET_FAILED', 'Không đặt lại được mật khẩu cho tài khoản này');
  }
  await audit(req, 'staff.password.reset', profile.id, profile.full_name);
  return ok(res, { id: profile.id }, 'Đã đặt lại mật khẩu. Hãy gửi mật khẩu mới qua kênh riêng.');
}
