import express from 'express';

export function apiReference() {
  const router = express.Router();
  router.get('/', (_req, res) => {
    res.type('html').send('<html><body>API docs</body></html>');
  });
  return router;
}
