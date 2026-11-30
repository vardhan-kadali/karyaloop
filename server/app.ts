import express, { type Express, NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createExtractRouter, type ExtractRouterOptions } from './routes/extract';
import { createHealthRouter } from './routes/health';
import { createRecordsRouter } from './routes/records';
import { createSyncRouter } from './routes/sync';
import { getDefaultRecordStore, type GrowthRecordStore } from './store/recordStore';
import type { ApiErrorResponse } from './validation/syncValidation';

export const SYNC_JSON_BODY_LIMIT = '2mb';

export interface CreateAppOptions {
  store?: GrowthRecordStore;
  isProdStatic?: boolean;
  distDir?: string;
  extractRouterOptions?: ExtractRouterOptions;
}

interface BodyParserHttpError {
  type?: string;
  status?: number;
  statusCode?: number;
  message?: string;
}

function sendJsonError(res: Response, statusCode: number, body: ApiErrorResponse): void {
  if (!res.headersSent) {
    res.status(statusCode).json(body);
  }
}

export function createApp(options: CreateAppOptions = {}): Express {
  const store = options.store ?? getDefaultRecordStore();
  const isProdStatic =
    options.isProdStatic ??
    (process.argv.includes('--prod') ||
      (process.env.NODE_ENV === 'production' && !process.argv.includes('--dev')));
  const distDir = options.distDir ?? path.resolve(__dirname, '../dist');

  const app = express();
  app.disable('x-powered-by');
  app.use('/api', express.json({ limit: SYNC_JSON_BODY_LIMIT }));

  app.use('/api', createHealthRouter(store));
  app.use('/api', createSyncRouter(store));
  app.use('/api', createRecordsRouter(store));
  app.use('/api', createExtractRouter(options.extractRouterOptions));

  app.use('/api', (_req: Request, res: Response) => {
    sendJsonError(res, 404, {
      error: 'NOT_FOUND',
      message: 'API route not found.'
    });
  });

  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const parserErr = (err ?? {}) as BodyParserHttpError;
    const status = parserErr.status ?? parserErr.statusCode;

    if (parserErr.type === 'entity.too.large' || status === 413) {
      sendJsonError(res, 413, {
        error: 'PAYLOAD_TOO_LARGE',
        message: 'Request body exceeds the 2 MB JSON payload limit.'
      });
      return;
    }

    if (
      parserErr.type === 'entity.parse.failed' ||
      (err instanceof SyntaxError && status === 400)
    ) {
      sendJsonError(res, 400, {
        error: 'INVALID_BATCH',
        message: 'Malformed JSON request body.',
        details: ['Request body could not be parsed as valid JSON.']
      });
      return;
    }

    if (status === 415 || parserErr.type === 'charset.unsupported' || parserErr.type === 'encoding.unsupported') {
      sendJsonError(res, 415, {
        error: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Unsupported request encoding or content type.'
      });
      return;
    }

    console.error('Unhandled /api error:', err);
    sendJsonError(res, 500, {
      error: 'INTERNAL_ERROR',
      message: 'Unexpected internal server error.'
    });
  });

  if (isProdStatic) {
    const indexHtmlPath = path.join(distDir, 'index.html');

    if (!fs.existsSync(indexHtmlPath)) {
      throw new Error(
        `Missing production frontend build at ${indexHtmlPath}. Run "npm run build" first.`
      );
    }

    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(indexHtmlPath);
    });
  } else {
    app.use((_req: Request, res: Response) => {
      res.status(404).json({
        error: 'DEV_API_ONLY',
        message:
          'Express is running in API-only development mode; open Vite dev server at http://localhost:5173.'
      });
    });
  }

  return app;
}
