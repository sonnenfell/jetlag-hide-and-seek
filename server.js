import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { FileJsonSessionRepository } from './server/store/FileJsonSessionRepository.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile?.(path.join(__dirname, '.env'));
} catch (err) {
  if (err?.code !== 'ENOENT') throw err;
}

const app = express();
app.use(express.json({ limit: '512kb' }));

const repo = new FileJsonSessionRepository({
  filePath: path.join(__dirname, 'data', 'jetlag-store.json'),
});

// SSE subscribers per sessionId
const sseClients = new Map();

function broadcastSession(sessionId) {
  const subscribers = sseClients.get(sessionId);
  if (!subscribers || subscribers.size === 0) return;

  for (const client of subscribers) {
    const sanitized = repo.sanitizeSessionForViewer(sessionId, client.playerId);
    if (!sanitized) continue;
    client.res.write(`event: session\n`);
    client.res.write(`data: ${JSON.stringify(sanitized)}\n\n`);
  }
}

function getTokenFromReq(req) {
  const headerToken = req.get('X-Player-Token');
  if (headerToken) return headerToken;
  if (typeof req.query?.token === 'string') return req.query.token;
  return undefined;
}

function handleError(res, err) {
  const status = err?.statusCode || 500;
  res.status(status).json({ error: err?.message || 'Interner Serverfehler' });
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    version: '0.1.0',
    hasGoogleMapsClientKey: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY),
    hasGoogleMapsServerKey: Boolean(process.env.GOOGLE_MAPS_API_KEY),
  });
});

app.get('/api/maps-config', (_req, res) => {
  res.json({
    apiKey: process.env.VITE_GOOGLE_MAPS_API_KEY || '',
    mapId: process.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID',
  });
});

app.post('/api/sessions', async (req, res) => {
  try {
    const result = await repo.createSession(req.body || {});
    res.status(201).json(result);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sessions/join', async (req, res) => {
  try {
    const result = await repo.joinSession(req.body || {});
    broadcastSession(result.session.id);
    res.status(200).json(result);
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/sessions/:id', async (req, res) => {
  try {
    const session = await repo.getSession(req.params.id, getTokenFromReq(req));
    if (!session) return res.status(404).json({ error: 'Raum nicht gefunden.' });
    return res.json(session);
  } catch (err) {
    return handleError(res, err);
  }
});

app.patch('/api/sessions/:id', async (req, res) => {
  try {
    const session = await repo.updateSession(
      req.params.id,
      getTokenFromReq(req),
      req.body || {}
    );
    broadcastSession(req.params.id);
    res.json(session);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sessions/:id/role', async (req, res) => {
  try {
    const session = await repo.updatePlayerState(
      req.params.id,
      getTokenFromReq(req),
      req.body || {}
    );
    broadcastSession(req.params.id);
    res.json(session);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sessions/:id/status', async (req, res) => {
  try {
    const session = await repo.transitionStatus(
      req.params.id,
      getTokenFromReq(req),
      req.body?.status
    );
    broadcastSession(req.params.id);
    res.json(session);
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/sessions/:id/events', async (req, res) => {
  await repo.init();
  const sessionId = req.params.id;
  const token = getTokenFromReq(req);
  const viewer = repo.resolveViewer(token);
  const playerId = viewer && viewer.sessionId === sessionId ? viewer.playerId : null;

  const initial = repo.sanitizeSessionForViewer(sessionId, playerId);
  if (!initial) {
    return res.status(404).json({ error: 'Raum nicht gefunden.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const client = { res, playerId };
  if (!sseClients.has(sessionId)) {
    sseClients.set(sessionId, new Set());
  }
  sseClients.get(sessionId).add(client);

  res.write(`event: session\n`);
  res.write(`data: ${JSON.stringify(initial)}\n\n`);

  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 20000);

  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.get(sessionId)?.delete(client);
  });
});

app.get('/api/plugins', async (_req, res) => {
  try {
    const plugins = await repo.listPlugins();
    res.json({ plugins });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/plugins', async (req, res) => {
  try {
    const { manifest, authorName } = req.body || {};
    if (!manifest || typeof manifest !== 'object' || !manifest.id || !manifest.name) {
      return res.status(400).json({ error: 'Gültiges Plugin-Manifest erforderlich.' });
    }
    const plugin = await repo.savePlugin(manifest, getTokenFromReq(req), authorName);
    return res.status(201).json({ plugin });
  } catch (err) {
    return handleError(res, err);
  }
});

const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir));
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
  return res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) next();
  });
});

const portArg = process.argv.find((a) => a.startsWith('--port='))?.split('=')[1];
const port = Number(process.env.PORT || portArg) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

if (process.env.NODE_ENV !== 'test') {
  app.listen(port, host, () => {
    console.log(`Jet Lag Server läuft auf http://localhost:${port}`);
  });
}

export { app, repo };
