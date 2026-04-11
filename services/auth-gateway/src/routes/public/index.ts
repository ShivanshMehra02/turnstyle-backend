// Public REST surface. Note the deliberate omission: there is NO
// public sign-up endpoint here. Buyer storefront sign-up and staff
// invite both go through identity-core, which then calls the internal
// admin API to provision the credential row. See
// docs/context/05-auth-identity-seam.md for the full direction
// argument. Adding sign-up here would collapse the boundary.
import { Router } from 'express';
import health from './health';
import jwks from './jwks';
import passwordReset from './password-reset';
import refresh from './refresh';
import signIn from './sign-in';
import signOut from './sign-out';
import v1 from './v1';

const router = Router();
router.use(health);
router.use(jwks);
router.use(signIn);
router.use(refresh);
router.use(signOut);
router.use(passwordReset);
router.use(v1);

export default router;
