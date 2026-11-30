import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function walkFiles(rootDir: string, currentDir = rootDir): string[] {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  const collected: string[] = [];
  for (const entry of entries) {
    const absPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collected.push(...walkFiles(rootDir, absPath));
    } else if (entry.isFile()) {
      collected.push(absPath);
    }
  }
  return collected;
}

function karyaLoopPwaPrecachePlugin(): Plugin {
  return {
    name: 'karyaloop-pwa-precache',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve(process.cwd(), 'dist');
      const swPath = path.join(distDir, 'sw.js');
      if (!fs.existsSync(swPath)) {
        throw new Error(`Missing built service worker at ${swPath}.`);
      }

      const allFiles = walkFiles(distDir).sort();
      const precacheUrls: string[] = ['/'];
      const hash = createHash('sha256');

      for (const absPath of allFiles) {
        const relPosix = `/${path.relative(distDir, absPath).split(path.sep).join('/')}`;
        if (
          relPosix === '/sw.js' ||
          relPosix.endsWith('.map') ||
          relPosix === '/api' ||
          relPosix.startsWith('/api/')
        ) {
          continue;
        }
        precacheUrls.push(relPosix);
        hash.update(relPosix);
        hash.update(fs.readFileSync(absPath));
      }

      const cacheName = `karyaloop-shell-${hash.digest('hex').slice(0, 12)}`;
      const uniqueUrls = Array.from(new Set(precacheUrls));
      const originalSw = fs.readFileSync(swPath, 'utf8');

      const cacheNamePattern = /const CACHE_NAME = '[^']+';/;
      const precachePattern = /const PRECACHE_URLS = \[[\s\S]*?\];/;

      if (!cacheNamePattern.test(originalSw) || !precachePattern.test(originalSw)) {
        throw new Error('Could not inject CACHE_NAME and PRECACHE_URLS into built dist/sw.js.');
      }

      const nextSw = originalSw
        .replace(cacheNamePattern, `const CACHE_NAME = '${cacheName}';`)
        .replace(precachePattern, `const PRECACHE_URLS = ${JSON.stringify(uniqueUrls, null, 2)};`);

      fs.writeFileSync(swPath, nextSw, 'utf8');
    }
  };
}

export default defineConfig({
  plugins: [react(), karyaLoopPwaPrecachePlugin()],
  build: {
    outDir: 'dist',
    emptyOutDir: true
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true
      }
    }
  }
});
