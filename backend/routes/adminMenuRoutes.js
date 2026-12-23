import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import * as c from '../controllers/adminMenuController.js';

const router = Router();
router.use(authenticate, requireRole('OWNER'));

router.get('/', c.getMenu);
router.post('/categories', c.createCategory);
router.patch('/categories/:id', c.updateCategory);
router.post('/products', c.createProduct);
router.patch('/products/:id', c.updateProduct);
router.post('/products/:productId/variants', c.createVariant);
router.patch('/variants/:variantId', c.updateVariant);
router.post('/products/:id/hide', c.hideProduct);

export default router;
