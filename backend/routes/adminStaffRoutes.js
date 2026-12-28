import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import * as c from '../controllers/adminStaffController.js';

const router = Router();
router.use(authenticate, requireRole('OWNER'));
router.get('/', c.listStaff);
router.post('/', c.createStaff);
router.patch('/:id', c.updateStaff);
router.post('/:id/reset-password', c.resetStaffPassword);
export default router;
