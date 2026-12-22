// Gộp vào router admin của GĐ5 (hoặc mount file này dưới /api/admin).
// Nếu requireRole của bạn nhận mảng thay vì nhiều đối số, đổi lại cho khớp.
import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import * as pay from '../controllers/paymentController.js';
import * as bill from '../controllers/billController.js';
import * as dash from '../controllers/dashboardController.js';

const router = Router();

// STAFF + OWNER
router.post('/orders/:id/payments', authenticate, requireRole('STAFF', 'OWNER'), pay.setMethod);
router.patch('/payments/:id/confirm', authenticate, requireRole('STAFF', 'OWNER'), pay.confirm);
router.get('/orders/:id/receipt', authenticate, requireRole('STAFF', 'OWNER'), bill.receipt);
router.post('/orders/:id/print-bill', authenticate, requireRole('STAFF', 'OWNER'), bill.printBill);

// OWNER
router.get('/dashboard/summary', authenticate, requireRole('OWNER'), dash.summary);
router.get('/dashboard/revenue', authenticate, requireRole('OWNER'), dash.revenue);
router.get('/dashboard/export/orders.csv', authenticate, requireRole('OWNER'), dash.exportOrders);
router.get('/dashboard/export/revenue.csv', authenticate, requireRole('OWNER'), dash.exportRevenue);

export default router;
