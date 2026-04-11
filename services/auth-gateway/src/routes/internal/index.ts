import { Router } from 'express';
import { requireHmac } from '../../middlewares/hmac';
import adminUsers from './admin-users';

const router = Router();
router.use('/admin', requireHmac, adminUsers);

export default router;
