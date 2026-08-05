const express = require('express');
const cors = require('cors');
const path = require('path');
const { getLatest, getTitle, search, getCatalog } = require('./api/anilibria');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const LIMIT_DEFAULT = 20;
const LIMIT_MAX = 50; // upstream API rejects larger values

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// Wrap async handlers so rejected promises reach the error middleware
const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

function normalizeLimit(raw) {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) return LIMIT_DEFAULT;
  return Math.min(n, LIMIT_MAX);
}

app.get('/api/updates', asyncHandler(async (req, res) => {
  const data = await getLatest(normalizeLimit(req.query.limit));
  res.json(data);
}));

app.get('/api/title/:idOrAlias', asyncHandler(async (req, res) => {
  const idOrAlias = String(req.params.idOrAlias).trim();
  if (!idOrAlias) return res.status(400).json({ error: 'Missing id or alias' });
  const data = await getTitle(idOrAlias);
  if (!data) return res.status(404).json({ error: 'Not found' });
  res.json(data);
}));

app.get('/api/search', asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json([]);
  const data = await search(q, normalizeLimit(req.query.limit));
  res.json(data);
}));

const CATALOG_TYPES = new Set(['all', 'movie', 'ongoing', 'completed']);
app.get('/api/catalog', asyncHandler(async (req, res) => {
  const type = String(req.query.type || 'all');
  if (!CATALOG_TYPES.has(type)) return res.status(400).json({ error: `Unknown type: ${type}` });
  const data = await getCatalog({ type, limit: normalizeLimit(req.query.limit) });
  res.json(data);
}));

// 404 for unknown API routes
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Central error handler
app.use((err, req, res, next) => {
  const status = err.response && err.response.status;
  if (status === 404) return res.status(404).json({ error: 'Not found' });
  console.error(`[${req.method} ${req.originalUrl}]`, err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// SPA fallback for non-API routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

app.listen(PORT, () => {
  console.log(`AniBest running at http://localhost:${PORT}`);
});