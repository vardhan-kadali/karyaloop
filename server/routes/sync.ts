import { NextFunction, Request, Response, Router } from 'express';
import type { GrowthRecordStore } from '../store/recordStore';
import {
  type ApiErrorResponse,
  validateSyncBatchEnvelope
} from '../validation/syncValidation';

export function createSyncRouter(store: GrowthRecordStore): Router {
  const router = Router();

  router.post('/sync', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const envelopeCheck = validateSyncBatchEnvelope(req.body);
      if (!envelopeCheck.ok) {
        const errorBody: ApiErrorResponse = {
          error: 'INVALID_BATCH',
          message: envelopeCheck.message,
          details: envelopeCheck.details
        };
        res.status(400).json(errorBody);
        return;
      }

      const outcome = await store.syncBatch(req.body);

      if (outcome.kind === 'invalid_batch') {
        const errorBody: ApiErrorResponse = {
          error: 'INVALID_BATCH',
          message: outcome.message,
          details: outcome.details
        };
        res.status(400).json(errorBody);
        return;
      }

      res.status(outcome.statusCode).json(outcome.body);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
