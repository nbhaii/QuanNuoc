import { z } from 'zod';
import { createPublicClient, supabaseAdmin } from '../config/supabase.js';
import { ok, fail } from '../utils/response.js';

const loginSchema = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(200) });
export async function login(req, res) {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'VALIDATION_ERROR', 'Email hoặc mật khẩu không hợp lệ');
  const client = createPublicClient();
  const { data, error } = await client.auth.signInWithPassword(parsed.data);
  if (error || !data.user || !data.session) return fail(res, 401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng');
  const { data: profile, error: profileError } = await supabaseAdmin.from('profiles')
    .select('id, full_name, role, is_active').eq('id', data.user.id).maybeSingle();
  if (profileError) return fail(res, 500, 'DB_ERROR', 'Không kiểm tra được hồ sơ nhân viên');
  if (!profile?.is_active) {
    await client.auth.signOut();
    return fail(res, 403, 'FORBIDDEN', 'Tài khoản chưa được kích hoạt hoặc đã bị khóa');
  }
  return ok(res, { session: data.session, user: { id: profile.id, email: data.user.email, full_name: profile.full_name, role: profile.role } }, 'Đăng nhập thành công');
}
export async function me(req, res) {
  const { data, error } = await supabaseAdmin.from('profiles')
    .select('id, full_name, phone, role, is_active').eq('id', req.user.id).maybeSingle();
  if (error) return fail(res, 500, 'DB_ERROR', 'Không tải được hồ sơ');
  if (!data?.is_active) return fail(res, 403, 'FORBIDDEN', 'Tài khoản đã bị khóa');
  return ok(res, data);
}
export function logout(_req, res) { return ok(res, null, 'Đã đăng xuất'); }
