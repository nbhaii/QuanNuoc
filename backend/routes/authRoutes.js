import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as c from '../controllers/authController.js';
import { authenticate } from '../middleware/auth.js';
const router = Router();
const loginLimit = rateLimit({ windowMs: 5 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { success: false, error: 'RATE_LIMITED', message: 'Bạn thử đăng nhập quá nhiều lần. Vui lòng chờ 5 phút.' } });
router.post('/login', loginLimit, c.login);
router.post('/logout', authenticate, c.logout);
router.get('/me', authenticate, c.me);
export default router;
