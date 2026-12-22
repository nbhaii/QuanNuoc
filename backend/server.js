import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { env } from './config/env.js';
import healthRouter from './routes/health.js';
import coreRoutes from './routes/coreRoutes.js';
import telegramRoutes from './routes/telegramRoutes.js';
import billingRoutes from './routes/billingRoutes.js';
import { start as startTelegramRetry } from './cron/telegramRetry.js';
import { fail } from './utils/response.js';

const app = express();
app.disable('x-powered-by');
app.use(helmet());
// Origin lạ không nhận được header CORS nên trình duyệt sẽ chặn
app.use(cors({ origin: env.allowedOrigins }));
app.use(express.json({ limit: '50kb' }));

app.use('/api/health', healthRouter);
app.use('/api', coreRoutes);
app.use('/api/admin/telegram', telegramRoutes); // phải đứng trước /api/admin
app.use('/api/admin', billingRoutes);

app.use((_req, res) => fail(res, 404, 'NOT_FOUND', 'Không tìm thấy đường dẫn'));
app.use((err, _req, res, _next) => {
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(err);
  fail(res, status, status === 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST',
    status === 500 ? 'Lỗi hệ thống' : 'Yêu cầu không hợp lệ');
});

app.listen(env.PORT, () => {
  console.log(`API chạy tại http://localhost:${env.PORT}`);
  if (env.TELEGRAM_BOT_TOKEN) startTelegramRetry();
});
