// Đọc và kiểm tra biến môi trường. Thiếu hoặc sai thì dừng ngay khi khởi động.
import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  FRONTEND_ORIGIN: z.string().min(1),
  SUPABASE_URL: z.url(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  SUPABASE_SECRET_KEY: z.string().min(20),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  CUSTOMER_BASE_URL: z.string().optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // chỉ in tên biến, không in giá trị
  const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
  console.error(`Biến môi trường thiếu hoặc sai: ${names}. Xem file .env.example`);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  allowedOrigins: parsed.data.FRONTEND_ORIGIN.split(',').map((s) => s.trim().replace(/\/$/, '')),
};
