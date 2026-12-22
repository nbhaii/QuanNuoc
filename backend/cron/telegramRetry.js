import cron from 'node-cron';
import { retryFailed } from '../services/telegramService.js';

let running = false; // tránh 2 lượt chạy chồng nhau

function start() {
  cron.schedule('* * * * *', async () => {
    if (running) return;
    running = true;
    try {
      const n = await retryFailed();
      if (n) console.log(`[telegram-retry] đã thử lại ${n} tin`);
    } catch (e) {
      console.error('[telegram-retry] lỗi:', e.message);
    } finally {
      running = false;
    }
  });
  console.log('[telegram-retry] cron đã chạy (mỗi 1 phút)');
}

export { start };
