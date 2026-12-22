import { supabaseAdmin } from '../config/supabase.js';
import { fail } from '../utils/response.js';

export async function authenticate(req, res, next) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return fail(res, 401, 'UNAUTHORIZED', 'Bạn chưa đăng nhập');
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) return fail(res, 401, 'UNAUTHORIZED', 'Phiên đăng nhập không hợp lệ');
  const { data: profile } = await supabaseAdmin
    .from('profiles').select('role, is_active').eq('id', data.user.id).maybeSingle();
  if (!profile?.is_active) return fail(res, 403, 'FORBIDDEN', 'Tài khoản đã bị khóa');
  req.user = { id: data.user.id, role: profile.role };
  next();
}

export const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user?.role) ? next() : fail(res, 403, 'FORBIDDEN', 'Không có quyền');
