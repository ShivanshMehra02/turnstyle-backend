// REST-style /v1 surface. Lives alongside the legacy /auth/* surface
// from the init pass; both call into the same lib/auth-flow.ts core.
// The e2e suite drives the wire shape: see tests/e2e/helpers/auth.ts
// and the auth-seam-* scenarios.
import { Router } from 'express';
import passwords from './passwords';
import passwordsResetRequest from './passwords-reset-request';
import passwordsResetConfirm from './passwords-reset-confirm';
import sessions from './sessions';
import sessionsDelete from './sessions-delete';
import sessionsRefresh from './sessions-refresh';

const router = Router();
router.use(sessions);
router.use(sessionsRefresh);
router.use(sessionsDelete);
router.use(passwords);
router.use(passwordsResetRequest);
router.use(passwordsResetConfirm);

export default router;
