import { createClient } from '@supabase/supabase-js';
import { env } from './env.js';

const options = { auth: { persistSession: false, autoRefreshToken: false } };

// Toàn quyền, bỏ qua RLS: chỉ dùng trong backend, sau khi đã tự kiểm tra quyền.
export const supabaseAdmin = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, options);

// Quyền như khách. Tạo client mới mỗi lần để phiên đăng nhập không bị dùng chung.
export const createPublicClient = () =>
  createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, options);
