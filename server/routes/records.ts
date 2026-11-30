import { Request, Response, Router } from 'express';
import type { GrowthRecordStore } from '../store/recordStore';
import type { ApiErrorResponse } from '../validation/syncValidation';

export function createRecordsRouter(store: GrowthRecordStore): Router {
  const router = Router();

  router.get('/records', async (_req: Request, res: Response) => {
    try {
      const result = await store.listRecords();
      res.status(200).json(result);
    } catch (err) {
      console.error('Failed to read server growth records:', err);
      const errorBody: ApiErrorResponse = {
        error: 'STORAGE_READ_ERROR',
        message: 'Server storage is unavailable or corrupted; unable to read records.'
      };
      res.status(500).json(errorBody);
    }
  });

  return router;
}
