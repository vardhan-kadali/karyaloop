import express, { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';

const portRaw = Number(process.env.PORT ?? 3000);
const port = Number.isInteger(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 3000;
const host = process.env.HOST;

const isProdStatic =
  process.argv.includes('--prod') ||
  (process.env.NODE_ENV === 'production' && !process.argv.includes('--dev'));

const app = express();
app.use(express.json());

app.get('/api/health', (_req: Request, res: Response) => {
  const hasLlmKey = Boolean(process.env.LLM_API_KEY?.trim());
  res.status(200).json({
    status: 'ok',
    service: 'karyaloop',
    timestamp: new Date().toISOString(),
    storage: {
      type: 'json-file',
      ready: false,
      recordCount: 0
    },
    llm: {
      configured: hasLlmKey,
      status: hasLlmKey ? 'configured' : 'key not set'
    }
  });
});

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({
    error: 'NOT_FOUND',
    message: 'API route not found.'
  });
});

if (isProdStatic) {
  const distDir = path.resolve(__dirname, '../dist');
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

const onListening = () => {
  const modeLabel = isProdStatic ? 'production (static + API)' : 'development (API-only)';
  const displayHost = host ?? 'localhost';
  console.log(`KaryaLoop server listening on http://${displayHost}:${port} [${modeLabel}]`);
};

if (host) {
  app.listen(port, host, onListening);
} else {
  app.listen(port, onListening);
}
