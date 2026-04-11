// Public JWKS endpoint. Every downstream service in the platform
// fetches this and feeds it into aws-jwt-verify. Keep the path and
// the response shape stable — they are part of the vendor contract.
import { Router } from 'express';
import { getJwksResponse } from '../../lib/keys';

const router = Router();

router.get('/.well-known/jwks.json', async (_req, res, next) => {
  try {
    const body = await getJwksResponse();
    res.json(body);
  } catch (err) {
    next(err);
  }
});

export default router;
