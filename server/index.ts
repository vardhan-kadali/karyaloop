import { createApp } from './app';
import { getDefaultRecordStore } from './store/recordStore';

const portRaw = Number(process.env.PORT ?? 3000);
const port = Number.isInteger(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 3000;
const host = process.env.HOST;

const isProdStatic =
  process.argv.includes('--prod') ||
  (process.env.NODE_ENV === 'production' && !process.argv.includes('--dev'));

const store = getDefaultRecordStore();
const app = createApp({ store, isProdStatic });

const onListening = () => {
  const modeLabel = isProdStatic ? 'production (static + API)' : 'development (API-only)';
  const displayHost = host ?? 'localhost';
  console.log(`KaryaLoop server listening on http://${displayHost}:${port} [${modeLabel}]`);
};

const server = host
  ? app.listen(port, host, onListening)
  : app.listen(port, onListening);

server.on('error', (err) => {
  console.error('KaryaLoop server startup error:', err);
  process.exit(1);
});

let isShuttingDown = false;

function handleShutdown(signal: NodeJS.Signals): void {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  console.log(`Received ${signal}; shutting down KaryaLoop server gracefully...`);

  const forceTimer = setTimeout(() => {
    console.error('Graceful shutdown timed out; exiting process.');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  server.close((err) => {
    const finalizeShutdown = async (): Promise<void> => {
      let storeCloseError: unknown = null;
      try {
        if (store.close) {
          await store.close();
        }
      } catch (closeErr) {
        storeCloseError = closeErr;
        console.error('Error closing KaryaLoop record store:', closeErr);
      } finally {
        clearTimeout(forceTimer);
      }

      if (err) {
        console.error('Error closing KaryaLoop HTTP server:', err);
        process.exit(1);
        return;
      }

      if (storeCloseError) {
        process.exit(1);
        return;
      }

      process.exit(0);
    };

    void finalizeShutdown();
  });
}

process.on('SIGINT', () => handleShutdown('SIGINT'));
process.on('SIGTERM', () => handleShutdown('SIGTERM'));
