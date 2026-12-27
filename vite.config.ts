/// <reference types="vitest/config" />
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** The threaded pose runtime needs shared memory, which browsers only allow on isolated pages. */
const ISOLATED = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

/**
 * Dev only: saves ?debug=1 sessions into tests/fixtures/sessions/ and serves the test clips in
 * tests/fixtures/external/ at /__clips/<name>.mp4, for ?replay= and dev/track.html.
 */
const fixtureWriter: Plugin = {
  name: 'fixture-writer',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/audio-manifest', (_req, res) => {
      const dir = 'client/public/audio';
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.mp3')) : []));
    });
    server.middlewares.use('/__fixtures/', (req, res) => {
      const name = decodeURIComponent((req.url ?? '').slice(1));
      if (req.method !== 'POST' || !/^sessions\/[\w-][\w.-]*\.json$/.test(name) || name.includes('..')) {
        res.statusCode = 400;
        res.end();
        return;
      }
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const path = `tests/fixtures/${name}`;
        mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true });
        writeFileSync(path, Buffer.concat(chunks));
        res.end('ok');
      });
    });
    server.middlewares.use('/__clips/', (req, res) => {
      const name = decodeURIComponent((req.url ?? '').slice(1).split('?')[0]);
      const path = `tests/fixtures/external/${name}`;
      if (!/^[\w-]+\.(mp4|json)$/.test(name) || !existsSync(path)) {
        res.statusCode = 404;
        return void res.end();
      }
      const size = statSync(path).size;
      const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
      const start = range ? Number(range[1]) : 0, end = range?.[2] ? Number(range[2]) : size - 1;
      res.writeHead(range ? 206 : 200, {
        ...ISOLATED, 'Content-Type': name.endsWith('.json') ? 'application/json' : 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
        ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
      });
      createReadStream(path, { start, end }).pipe(res);
    });
  },
};

export default defineConfig({
  plugins: [fixtureWriter],
  root: 'client',
  publicDir: 'public',
  // No dynamic imports, so the modulepreload polyfill would be dead weight in the entry chunk.
  worker: { format: 'es' },
  build: { outDir: '../dist/client', emptyOutDir: true, chunkSizeWarningLimit: 2000, modulePreload: { polyfill: false } },
  server: {
    port: 5173,
    headers: ISOLATED,
    proxy: { '/ws': { target: 'ws://localhost:3000', ws: true }, '/api': 'http://localhost:3000' },
  },
  test: {
    root: '.',
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
