import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, requireRole } from '../middleware/auth.js';
import { confirm } from '../controllers/paymentController.js';

const router = Router();
const confirmLimit = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

router.use(authenticate, requireRole('STAFF', 'OWNER'));
router.patch('/:id/confirm', confirmLimit, confirm);

export default router;
