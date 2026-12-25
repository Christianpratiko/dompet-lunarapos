import express from 'express';
import compression from 'compression';
import { readFile } from 'node:fs/promises';
import { pool, waitForDb } from './db.mjs';
import { authRouter, authCallbackRouter } from './routes/auth.mjs';
import { stateRouter } from './routes/state.mjs';
import { planRouter } from './routes/plan.mjs';
import { accountsRouter } from './routes/accounts.mjs';
import { reportsRouter } from './routes/reports.mjs';
import { importRouter } from './routes/import.mjs';
import { aiRouter } from './routes/ai.mjs';
import { householdsRouter } from './households.mjs';
import { ensureHouseholdAccounts } from './seed.mjs';

const app = express();

// The bundle is served uncompressed otherwise: ~4.5x smaller over the wire for JS/CSS/JSON.
app.use(compression());
// Receipt scans carry a base64 image; mounted before the smaller global parser.
app.use('/api/ai', express.json({ limit: '8mb' }), aiRouter(pool));
app.use('/api/import', express.json({ limit: '1mb' }), importRouter(pool));
app.use(express.json({ limit: '256kb' }));

app.use('/api/auth', authRouter(pool));
app.use('/auth', authCallbackRouter(pool));
app.use('/api', stateRouter(pool));
app.use('/api', planRouter(pool));
app.use('/api', accountsRouter(pool));
app.use('/api', reportsRouter(pool));
app.use('/api', householdsRouter(pool));

// Hashed build assets: cache hard; a missing asset is a real 404, never the SPA shell.
app.use('/_app', express.static('public/_app', { maxAge: '1y', immutable: true }));
app.use(
  express.static('public', {
    setHeaders(res, filePath) {
      // HTML shell, service worker, and manifest must revalidate on every deploy.
      if (filePath.endsWith('/sw.js')) res.setHeader('Cache-Control', 'no-store');
      else if (/\.(html|webmanifest)$/.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
    }
  })
);

// SPA fallback only for client-side routes (no file extension, not /api or /_app).
app.use((req, res, next) => {
  if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api/') || req.path.startsWith('/_app/')) return next();
  if (/\.[a-z0-9]+$/i.test(req.path)) return next();
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile('index.html', { root: 'public' });
});

app.use((_req, res) => {
  res.status(404).set('Cache-Control', 'no-store').type('text/plain').send('Not found');
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'internal' });
});

const port = Number(process.env.PORT ?? 3000);
await waitForDb();
await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
await pool.query('delete from sessions where valid_until <= now()');
await ensureHouseholdAccounts(pool);
app.listen(port, '0.0.0.0', () => console.log(`api listening on :${port}`));
