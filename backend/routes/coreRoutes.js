import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, requireRole } from '../middleware/auth.js';
import * as c from '../controllers/coreController.js';

const router = Router();
const loginLimit = rateLimit({ windowMs: 5 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, message: { success: false, error: 'RATE_LIMIT', message: 'Bạn thử đăng nhập quá nhiều lần. Vui lòng chờ 5 phút.' } });
const orderLimit = rateLimit({ windowMs: 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false });
const trackLimit = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false });

router.post('/auth/login', loginLimit, c.login);
router.get('/auth/me', authenticate, c.me);
router.get('/categories', c.categories);
router.get('/products', c.products);
router.get('/tables/qr/:token', c.tableByQr);
router.get('/settings/public', c.publicSettings);
router.post('/orders', orderLimit, c.createOrder);
router.get('/orders/track/:code', trackLimit, c.trackOrder);

router.get('/admin/orders', authenticate, requireRole('STAFF', 'OWNER'), c.adminOrders);
router.get('/admin/orders/:id', authenticate, requireRole('STAFF', 'OWNER'), c.adminOrderDetail);
router.patch('/admin/orders/:id/status', authenticate, requireRole('STAFF', 'OWNER'), c.updateOrderStatus);
router.post('/admin/orders/:id/cancel', authenticate, requireRole('STAFF', 'OWNER'), c.cancelOrder);

export default router;
