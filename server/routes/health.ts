import { NextFunction, Request, Response, Router } from 'express';
import type { GrowthRecordStore } from '../store/recordStore';
import type { HealthPayload } from '../validation/syncValidation';

export function createHealthRouter(store: GrowthRecordStore): Router {
  const router = Router();

  // Lightweight liveness probe for container/platform health checks without querying storage.
  router.get('/livez', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      service: 'karyaloop',
      live: true,
      timestamp: new Date().toISOString()
    });
  });

  router.get('/health', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const hasLlmKey = Boolean(process.env.LLM_API_KEY?.trim());
      const storage = await store.getHealthSnapshot();

      const payload: HealthPayload = {
        status: 'ok',
        service: 'karyaloop',
        timestamp: new Date().toISOString(),
        storage,
        llm: {
          configured: hasLlmKey,
          status: hasLlmKey ? 'configured' : 'key not set'
        }
      };

      res.status(200).json(payload);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
