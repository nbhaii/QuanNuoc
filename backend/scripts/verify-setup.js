// Kiểm tra project Supabase thật: npm run verify   (chỉ đọc, không tạo dữ liệu)
import { env } from '../config/env.js';
import { supabaseAdmin, createPublicClient } from '../config/supabase.js';

const guest = createPublicClient();
let failed = 0;
const check = (pass, label, detail = '') => {
  console.log(`${pass ? 'ĐẠT ' : 'LỖI '} ${label}${!pass && detail ? ` (${detail})` : ''}`);
  if (!pass) failed += 1;
};
// 42501 = PostgreSQL "permission denied": đúng là bị chặn, không phải lỗi mạng
const denied = async (query, label) => {
  const { error } = await query;
  check(error?.code === '42501', label, error ? error.message : 'đọc/gọi được!');
};

const settings = await supabaseAdmin.from('settings').select('key');
check(!settings.error && settings.data.length >= 3, 'Backend đọc được cấu hình (schema + seed)', settings.error?.message);

for (const table of ['categories', 'products']) {
  const { error } = await guest.from(table).select('id').limit(1);
  check(!error, `Khách xem được ${table}`, error?.message);
}
for (const table of ['orders', 'order_items', 'payments', 'dining_tables', 'profiles', 'settings', 'telegram_recipients']) {
  await denied(guest.from(table).select('*').limit(1), `Khách KHÔNG đọc được ${table}`);
}
await denied(
  guest.rpc('create_order', { p_client_request_id: 'verify-setup', p_order_type: 'takeaway', p_items: [] }),
  'Khách KHÔNG gọi thẳng được create_order',
);

const bucket = await supabaseAdmin.storage.getBucket('product-images');
check(!bucket.error, 'Có kho ảnh product-images', bucket.error?.message);

const auth = await fetch(`${env.SUPABASE_URL}/auth/v1/settings`, {
  headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY },
}).then((r) => r.json());
check(auth.disable_signup === true, 'Đã tắt đăng ký công khai');

const owners = await supabaseAdmin.from('profiles').select('id').eq('role', 'OWNER').eq('is_active', true);
check(!owners.error && owners.data.length > 0, 'Đã có tài khoản OWNER', owners.error?.message);

console.log(failed ? `\nCòn ${failed} mục chưa đạt.` : '\nTất cả đạt.');
process.exit(failed ? 1 : 0);
