import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as c from '../controllers/orderController.js';
const router = Router();
const createLimit = rateLimit({ windowMs: 60_000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { success: false, error: 'RATE_LIMITED', message: 'Bạn đặt món quá nhanh. Vui lòng thử lại sau.' } });
const trackLimit = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false });
router.post('/', createLimit, c.createOrder);
router.get('/track/:order_code', trackLimit, c.trackOrder);
export default router;
