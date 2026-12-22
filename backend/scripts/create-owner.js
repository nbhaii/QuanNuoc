// Tạo tài khoản OWNER đầu tiên:  npm run create-owner -- email@quan.com "Họ Tên"
import { createInterface } from 'node:readline';
import { supabaseAdmin } from '../config/supabase.js';

const [email, fullName] = process.argv.slice(2);
if (!email || !fullName) {
  console.error('Cách dùng: npm run create-owner -- email@quan.com "Họ Tên"');
  process.exit(1);
}

// Hỏi mật khẩu và không hiện ký tự lên màn hình (không lưu vào lịch sử lệnh)
function askPassword() {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((resolve) => {
    rl.question('Mật khẩu (tối thiểu 10 ký tự): ', (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    rl._writeToOutput = () => {};
  });
}

const password = await askPassword();
if (password.length < 10) {
  console.error('Mật khẩu quá ngắn.');
  process.exit(1);
}

const { data, error } = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true });
if (error) {
  console.error('Không tạo được tài khoản:', error.message);
  process.exit(1);
}

const { error: profileError } = await supabaseAdmin
  .from('profiles')
  .insert({ id: data.user.id, full_name: fullName, role: 'OWNER' });
if (profileError) {
  await supabaseAdmin.auth.admin.deleteUser(data.user.id); // dọn lại nếu dở dang
  console.error('Không tạo được hồ sơ:', profileError.message);
  process.exit(1);
}
console.log(`Đã tạo OWNER: ${email}`);
