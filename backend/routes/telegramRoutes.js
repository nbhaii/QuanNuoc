import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import * as c from '../controllers/telegramController.js';

const router = Router();

router.use(authenticate, requireRole('OWNER'));

router.get('/recipients', c.listRecipients);
router.post('/recipients', c.addRecipient);
router.patch('/recipients/:id', c.updateRecipient);
router.delete('/recipients/:id', c.deleteRecipient);
router.post('/test', c.sendTest);
router.get('/logs', c.listLogs);
router.post('/retry/:log_id', c.retryOne);

export default router;
