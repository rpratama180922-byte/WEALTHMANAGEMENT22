import { Router } from 'express';
import { pool } from '../../db/index.ts';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'WealthTerminal',
    timestamp: new Date().toISOString(),
  });
});

healthRouter.get('/health/db', async (_req, res) => {
  const startedAt = performance.now();
  try {
    await pool.query('SELECT 1 AS ok');
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
    res.json({
      connected: true,
      engine: 'Cloud SQL PostgreSQL',
      latencyMs,
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Cloud SQL connectivity check failed:', err instanceof Error ? err.message : err);
    res.status(503).json({
      connected: false,
      engine: 'Cloud SQL PostgreSQL',
      message: 'Koneksi Cloud SQL tidak tersedia.',
      checkedAt: new Date().toISOString(),
    });
  }
});
