/**
 * Scholar's Almanac server entry point.
 * Serves the static almanac and the /api routes, and applies the schema on boot.
 */
require('dotenv').config();
const path = require('path');
const express = require('express');
const { migrate } = require('../db/migrate');
const { attachStudent } = require('./auth');
const api = require('./api');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(attachStudent);

app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'scholars-almanac', ai: Boolean(process.env.AI_API_KEY) });
});

app.use('/api', api);

app.use(express.static(PUBLIC_DIR, { extensions: ['html'], maxAge: '1h', index: 'index.html' }));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.use((req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error('[api]', err);
  res.status(status).json({ error: err.message || 'Internal server error' });
});

migrate()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Scholar's Almanac listening on http://0.0.0.0:${PORT}`);
      console.log(`  database: ${process.env.DATABASE_URL ? 'configured' : 'MISSING (set DATABASE_URL in .env)'}`);
      console.log(`  ai:       ${process.env.AI_API_KEY ? 'configured' : 'not configured (set AI_API_KEY in .env)'}`);
    });
  })
  .catch((err) => {
    console.error('[boot] migration failed:', err.message);
    process.exit(1);
  });
