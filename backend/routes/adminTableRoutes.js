import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import * as c from '../controllers/adminTableController.js';

const router = Router();
router.use(authenticate, requireRole('OWNER'));
router.get('/', c.listTables);
router.post('/', c.createTable);
router.patch('/:id', c.updateTable);
router.post('/:id/reset-qr', c.resetQr);
export default router;
