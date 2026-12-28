import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { env } from './config/env.js';
import healthRouter from './routes/health.js';
import authRoutes from './routes/authRoutes.js';
import menuRoutes from './routes/menuRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import adminOrderRoutes from './routes/adminOrderRoutes.js';
import adminMenuRoutes from './routes/adminMenuRoutes.js';
import adminTableRoutes from './routes/adminTableRoutes.js';
import adminStaffRoutes from './routes/adminStaffRoutes.js';
import telegramRoutes from './routes/telegramRoutes.js';
import billingRoutes from './routes/billingRoutes.js';
import { start as startTelegramRetry } from './cron/telegramRetry.js';
import { fail } from './utils/response.js';

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: env.allowedOrigins }));
app.use(express.json({ limit: '50kb' }));

app.use('/api/health', healthRouter);
app.use('/api/auth', authRoutes);
app.use('/api', menuRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/admin/orders', adminOrderRoutes);
app.use('/api/admin/menu', adminMenuRoutes);
app.use('/api/admin/tables', adminTableRoutes);
app.use('/api/admin/staff', adminStaffRoutes);
app.use('/api/admin/telegram', telegramRoutes);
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
