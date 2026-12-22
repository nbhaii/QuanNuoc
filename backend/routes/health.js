import { Router } from 'express';
import { supabaseAdmin } from '../config/supabase.js';
import { ok, fail } from '../utils/response.js';

const router = Router();

router.get('/', async (_req, res) => {
  const { error } = await supabaseAdmin.from('settings').select('key').limit(1);
  if (error) {
    console.error('Health check:', error.message);
    return fail(res, 503, 'DB_UNAVAILABLE', 'Không kết nối được cơ sở dữ liệu');
  }
  return ok(res, { database: 'up', time: new Date().toISOString() });
});

export default router;
