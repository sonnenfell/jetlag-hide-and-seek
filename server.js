import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { FileJsonSessionRepository } from './server/store/FileJsonSessionRepository.js';
import {
  computeLiveMaxReachability,
  fetchNearbyStops,
  fetchStopDepartures,
} from './server/transit/reachabilityEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile?.(path.join(__dirname, '.env'));
} catch (err) {
  if (err?.code !== 'ENOENT') throw err;
}

const app = express();
app.use(express.json({ limit: '512kb' }));

const repo = new FileJsonSessionRepository({
  inMemory: process.env.NODE_ENV === 'test',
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
    version: '1.0.0',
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

app.post('/api/sessions/:id/overlays', async (req, res) => {
  try {
    const overlay = await repo.addOverlay(
      req.params.id,
      getTokenFromReq(req),
      req.body || {}
    );
    broadcastSession(req.params.id);
    res.status(201).json({ overlay });
  } catch (err) {
    handleError(res, err);
  }
});

app.patch('/api/sessions/:id/overlays/:overlayId', async (req, res) => {
  try {
    const overlay = await repo.updateOverlay(
      req.params.id,
      getTokenFromReq(req),
      req.params.overlayId,
      req.body || {}
    );
    broadcastSession(req.params.id);
    res.json({ overlay });
  } catch (err) {
    handleError(res, err);
  }
});

app.delete('/api/sessions/:id/overlays/:overlayId', async (req, res) => {
  try {
    const result = await repo.deleteOverlay(
      req.params.id,
      getTokenFromReq(req),
      req.params.overlayId
    );
    broadcastSession(req.params.id);
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

// Questions & Answers
app.post('/api/sessions/:id/questions', async (req, res) => {
  try {
    const question = await repo.askQuestion(
      req.params.id,
      getTokenFromReq(req),
      req.body || {}
    );
    broadcastSession(req.params.id);
    res.status(201).json({ question });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sessions/:id/questions/:qid/answer', async (req, res) => {
  try {
    const session = await repo.answerQuestion(
      req.params.id,
      getTokenFromReq(req),
      req.params.qid,
      req.body || {}
    );
    broadcastSession(req.params.id);
    res.json({ session });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sessions/:id/questions/:qid/veto', async (req, res) => {
  try {
    const session = await repo.vetoQuestion(
      req.params.id,
      getTokenFromReq(req),
      req.params.qid,
      req.body || {}
    );
    broadcastSession(req.params.id);
    res.json({ session });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sessions/:id/questions/:qid/randomize', async (req, res) => {
  try {
    const session = await repo.randomizeQuestion(
      req.params.id,
      getTokenFromReq(req),
      req.params.qid,
      req.body || {}
    );
    broadcastSession(req.params.id);
    res.json({ session });
  } catch (err) {
    handleError(res, err);
  }
});

// Private Deck & Draft Mode
app.post('/api/sessions/:id/deck/draft', async (req, res) => {
  try {
    const deck = await repo.submitDeckDraft(
      req.params.id,
      getTokenFromReq(req),
      req.body || {}
    );
    broadcastSession(req.params.id);
    res.json({ deck });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sessions/:id/deck/draw', async (req, res) => {
  try {
    const deck = await repo.drawCardsForPlayer(
      req.params.id,
      getTokenFromReq(req),
      req.body || {}
    );
    broadcastSession(req.params.id);
    res.json({ deck });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sessions/:id/deck/keep', async (req, res) => {
  try {
    const deck = await repo.keepPendingCards(
      req.params.id,
      getTokenFromReq(req),
      req.body?.instanceIds
    );
    broadcastSession(req.params.id);
    res.json({ deck });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sessions/:id/deck/play', async (req, res) => {
  try {
    const result = await repo.playCardFromHand(
      req.params.id,
      getTokenFromReq(req),
      req.body || {}
    );
    broadcastSession(req.params.id);
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sessions/:id/deck/discard', async (req, res) => {
  try {
    const deck = await repo.discardCardsFromHand(
      req.params.id,
      getTokenFromReq(req),
      req.body?.instanceIds
    );
    broadcastSession(req.params.id);
    res.json({ deck });
  } catch (err) {
    handleError(res, err);
  }
});

// Private Prepared Photos
app.post('/api/sessions/:id/prepared-photos', async (req, res) => {
  try {
    const photo = await repo.addPreparedPhoto(
      req.params.id,
      getTokenFromReq(req),
      req.body || {}
    );
    broadcastSession(req.params.id);
    res.status(201).json({ photo });
  } catch (err) {
    handleError(res, err);
  }
});

app.delete('/api/sessions/:id/prepared-photos/:pid', async (req, res) => {
  try {
    const result = await repo.deletePreparedPhoto(
      req.params.id,
      getTokenFromReq(req),
      req.params.pid
    );
    broadcastSession(req.params.id);
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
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

const WMO_LABELS_DE = {
  0: 'Klarer Himmel',
  1: 'Überwiegend klar',
  2: 'Teilweise bewölkt',
  3: 'Bedeckt',
  45: 'Nebel',
  48: 'Reifnebel',
  51: 'Leichter Nieselregen',
  53: 'Mäßiger Nieselregen',
  55: 'Starker Nieselregen',
  61: 'Leichter Regen',
  63: 'Mäßiger Regen',
  65: 'Starker Regen',
  71: 'Leichter Schneefall',
  73: 'Mäßiger Schneefall',
  75: 'Starker Schneefall',
  80: 'Regenschauer',
  81: 'Kräftige Regenschauer',
  82: 'Heftige Regenschauer',
  95: 'Gewitter',
  96: 'Gewitter mit Hagel',
};

app.get('/api/weather', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ error: 'Gültige Koordinaten (lat, lng) erforderlich.' });
  }

  try {
    const meteoUrl = new URL('https://api.open-meteo.com/v1/forecast');
    meteoUrl.searchParams.set('latitude', String(lat));
    meteoUrl.searchParams.set('longitude', String(lng));
    meteoUrl.searchParams.set(
      'current',
      'temperature_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,wind_speed_10m'
    );
    meteoUrl.searchParams.set(
      'hourly',
      'temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m'
    );
    meteoUrl.searchParams.set('daily', 'sunrise,sunset');
    meteoUrl.searchParams.set('forecast_days', '1');
    meteoUrl.searchParams.set('timezone', 'auto');

    const [meteoResp, rvResp] = await Promise.allSettled([
      fetch(meteoUrl.toString(), { signal: AbortSignal.timeout(7000) }),
      fetch('https://api.rainviewer.com/public/weather-maps.json', {
        signal: AbortSignal.timeout(5000),
      }),
    ]);

    if (meteoResp.status !== 'fulfilled' || !meteoResp.value.ok) {
      return res.status(502).json({ error: 'Wetterdienst (Open-Meteo) vorübergehend nicht erreichbar.' });
    }

    const meteo = await meteoResp.value.json();
    let radarTileUrlTemplate = null;
    let radarTimestamp = null;

    if (rvResp.status === 'fulfilled' && rvResp.value.ok) {
      const rv = await rvResp.value.json().catch(() => null);
      const past = rv?.radar?.past || [];
      const latest = past[past.length - 1];
      if (rv?.host && latest?.path) {
        radarTileUrlTemplate = `${rv.host}${latest.path}/256/{z}/{x}/{y}/2/1_1.png`;
        radarTimestamp = latest.time * 1000;
      }
    }

    const cur = meteo.current || {};
    const hourlyTimes = meteo.hourly?.time || [];
    const hourly = hourlyTimes.slice(0, 8).map((time, idx) => ({
      time,
      temperatureC: meteo.hourly?.temperature_2m?.[idx] ?? 0,
      precipitationProbability: meteo.hourly?.precipitation_probability?.[idx] ?? 0,
      precipitationMm: meteo.hourly?.precipitation?.[idx] ?? 0,
      weatherCode: meteo.hourly?.weather_code?.[idx] ?? 0,
      windSpeedKmh: meteo.hourly?.wind_speed_10m?.[idx] ?? 0,
    }));

    const code = Number(cur.weather_code ?? 0);
    return res.json({
      provider: 'Open-Meteo + RainViewer',
      fetchedAt: Date.now(),
      location: { lat, lng },
      temperatureC: cur.temperature_2m ?? 0,
      apparentTemperatureC: cur.apparent_temperature ?? cur.temperature_2m ?? 0,
      windSpeedKmh: cur.wind_speed_10m ?? 0,
      precipitationMm: cur.precipitation ?? 0,
      cloudCoverPct: cur.cloud_cover ?? 0,
      weatherCode: code,
      weatherLabel: WMO_LABELS_DE[code] || 'Wechselhaft',
      isDay: Boolean(cur.is_day ?? 1),
      sunrise: meteo.daily?.sunrise?.[0],
      sunset: meteo.daily?.sunset?.[0],
      radarTileUrlTemplate,
      radarTimestamp,
      hourly,
    });
  } catch {
    return res.status(502).json({ error: 'Wetterabfrage fehlgeschlagen.' });
  }
});

// Narrow Google Maps Server-Key proxy helper + OSM Nominatim FOSS fallback
const TRAVEL_MODES = new Set(['DRIVE', 'WALK', 'BICYCLE', 'TRANSIT', 'TWO_WHEELER']);
const MODE_ALIAS = { DRIVING: 'DRIVE', WALKING: 'WALK', BICYCLING: 'BICYCLE' };
const PLACE_ID_RE = /^[A-Za-z0-9_-]{1,256}$/;

const toLatLng = (c) => {
  const latitude = c?.latitude ?? c?.lat;
  const longitude = c?.longitude ?? c?.lng;
  return Number.isFinite(latitude) &&
    Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) &&
    Math.abs(longitude) <= 180
    ? { latitude, longitude }
    : null;
};

const toWaypoint = (w) => {
  if (typeof w === 'string' && w.trim() && w.length <= 300) return { address: w.trim() };
  const placeId = typeof w?.placeId === 'string' ? w.placeId.replace(/^places\//, '') : '';
  if (PLACE_ID_RE.test(placeId)) return { placeId };
  const latLng = toLatLng(w);
  return latLng ? { location: { latLng } } : null;
};

async function forwardMaps(res, { url, fieldMask, body }) {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    return res.status(501).json({
      error: 'Kein GOOGLE_MAPS_API_KEY auf dem Server hinterlegt (OpenStreetMap-Modus ist aktiv).',
    });
  }
  try {
    const resp = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        'X-Goog-Api-Key': apiKey,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(fieldMask ? { 'X-Goog-FieldMask': fieldMask } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(8000),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return res.status(resp.status).json({ error: data?.error?.message || 'Maps-API-Fehler.' });
    }
    return res.status(200).json(data);
  } catch {
    return res.status(502).json({ error: 'Maps-Dienst nicht erreichbar.' });
  }
}

app.get('/api/geocode', async (req, res) => {
  const address = typeof req.query?.address === 'string' ? req.query.address.trim() : '';
  const provider = req.query?.provider === 'google' ? 'google' : 'osm';
  if (!address || address.length > 300) {
    return res.status(400).json({ error: 'Suchbegriff (1-300 Zeichen) erforderlich.' });
  }

  if (provider === 'google' && process.env.GOOGLE_MAPS_API_KEY) {
    const u = new URL('https://geocode.googleapis.com/v4/geocode/address');
    u.searchParams.set('address.addressLines', address);
    return forwardMaps(res, {
      url: u.toString(),
      fieldMask: 'results.placeId,results.formattedAddress,results.location,results.viewport',
    });
  }

  try {
    const nom = new URL('https://nominatim.openstreetmap.org/search');
    nom.searchParams.set('q', address);
    nom.searchParams.set('format', 'jsonv2');
    nom.searchParams.set('limit', '6');
    nom.searchParams.set('addressdetails', '1');
    const resp = await fetch(nom.toString(), {
      headers: {
        'User-Agent': 'JetLagHideAndSeekWebApp/0.2 (https://github.com/sonnenfell/jetlag-hide-and-seek)',
        'Accept-Language': 'de,en',
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!resp.ok) {
      return res.status(502).json({ error: 'OSM Nominatim Geocoding fehlgeschlagen.' });
    }
    const raw = await resp.json();
    const results = (Array.isArray(raw) ? raw : []).map((item) => ({
      name: item.name || item.display_name?.split(',')[0] || address,
      displayName: item.display_name || address,
      position: { lat: Number(item.lat), lng: Number(item.lon) },
      provider: 'osm',
      category: item.type,
    }));
    return res.json({ results });
  } catch {
    return res.status(502).json({ error: 'Geocoding-Dienst nicht erreichbar.' });
  }
});

app.get('/api/geocode/suggest-start', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Gültige Koordinaten erforderlich.' });
  }
  try {
    const overpassQuery = `[out:json][timeout:6];(node["railway"="station"](around:8000,${lat},${lng}););out center 5;`;
    const resp = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(overpassQuery)}`,
      signal: AbortSignal.timeout(7000),
    });
    if (resp.ok) {
      const data = await resp.json();
      const stations = (data.elements || []).filter((e) => e.tags?.name);
      const preferred =
        stations.find((s) => /hauptbahnhof|central|hbf/i.test(s.tags.name)) || stations[0];
      if (preferred) {
        return res.json({
          suggestion: {
            name: preferred.tags.name,
            displayName: `${preferred.tags.name} (Bahnhof nahe Zentrum)`,
            position: { lat: preferred.lat, lng: preferred.lon },
            provider: 'osm',
            category: 'station',
          },
        });
      }
    }
  } catch {
    // Fallback below
  }
  return res.json({
    suggestion: {
      name: 'Zentraler Startpunkt',
      displayName: 'Regionszentrum (Fallback ohne ÖPNV-Treffer)',
      position: { lat, lng },
      provider: 'osm',
    },
  });
});

app.post('/api/places/search', (req, res) => {
  const textQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (!textQuery || textQuery.length > 200) {
    return res.status(400).json({ error: 'query (1-200 Zeichen) erforderlich.' });
  }
  const radius = Math.min(Math.max(Number(req.body?.radiusMeters) || 5000, 1), 50000);
  const center = toLatLng(req.body?.center);
  return forwardMaps(res, {
    url: 'https://places.googleapis.com/v1/places:searchText',
    fieldMask: 'places.id,places.displayName,places.formattedAddress,places.location',
    body: {
      textQuery,
      pageSize: 10,
      ...(center ? { locationBias: { circle: { center, radius } } } : {}),
    },
  });
});

app.post('/api/places/autocomplete', (req, res) => {
  const input = typeof req.body?.input === 'string' ? req.body.input.trim() : '';
  if (input.length < 2 || input.length > 200) {
    return res.status(400).json({ error: 'input (2-200 Zeichen) erforderlich.' });
  }
  const sessionToken =
    typeof req.body?.sessionToken === 'string' && req.body.sessionToken.length <= 128
      ? req.body.sessionToken
      : undefined;
  return forwardMaps(res, {
    url: 'https://places.googleapis.com/v1/places:autocomplete',
    fieldMask: 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text',
    body: { input, ...(sessionToken ? { sessionToken } : {}) },
  });
});

app.get('/api/places/:placeId', (req, res) => {
  const placeId = String(req.params.placeId).replace(/^places\//, '');
  if (!PLACE_ID_RE.test(placeId)) {
    return res.status(400).json({ error: 'Ungültige placeId.' });
  }
  const u = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`);
  if (typeof req.query.sessionToken === 'string' && req.query.sessionToken.length <= 128) {
    u.searchParams.set('sessionToken', req.query.sessionToken);
  }
  return forwardMaps(res, {
    url: u.toString(),
    fieldMask: 'id,displayName,formattedAddress,location,viewport',
  });
});

app.post('/api/routes', (req, res) => {
  const origin = toWaypoint(req.body?.origin);
  const destination = toWaypoint(req.body?.destination);
  const raw =
    req.body?.travelMode === undefined
      ? 'TRANSIT'
      : typeof req.body.travelMode === 'string'
        ? req.body.travelMode.toUpperCase()
        : '';
  const travelMode = MODE_ALIAS[raw] ?? raw;
  if (!origin || !destination || !TRAVEL_MODES.has(travelMode)) {
    return res.status(400).json({ error: 'Gültiger Start, Ziel und travelMode erforderlich.' });
  }
  return forwardMaps(res, {
    url: 'https://routes.googleapis.com/directions/v2:computeRoutes',
    fieldMask: 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
    body: { origin, destination, travelMode },
  });
});

// FOSS Transit & Theoretical Max Reachability Endpoints
app.get('/api/transit/stops', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const radius = Number(req.query.radius) || 2500;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Gültige Koordinaten (lat, lng) erforderlich.' });
  }
  try {
    const stops = await fetchNearbyStops(lat, lng, radius);
    return res.json({ stops });
  } catch {
    return res.status(502).json({ error: 'Haltestellenabfrage fehlgeschlagen.' });
  }
});

app.get('/api/transit/departures', async (req, res) => {
  const stopId = typeof req.query.stopId === 'string' ? req.query.stopId.trim() : '';
  const duration = Number(req.query.duration) || 60;
  if (!stopId) {
    return res.status(400).json({ error: 'stopId erforderlich.' });
  }
  try {
    const result = await fetchStopDepartures(stopId, duration);
    return res.json(result);
  } catch {
    return res.status(502).json({ error: 'Abfahrtsabfrage fehlgeschlagen.' });
  }
});

app.post('/api/transit/reachability', async (req, res) => {
  const origin = req.body?.origin;
  const durationMinutes = Number(req.body?.durationMinutes) || 45;
  let allowedModes = Array.isArray(req.body?.allowedModes)
    ? req.body.allowedModes
    : ['rail', 'regional', 'sbahn', 'ubahn', 'tram', 'bus', 'ferry'];

  if (
    !origin ||
    !Number.isFinite(origin.lat) ||
    !Number.isFinite(origin.lng) ||
    Math.abs(origin.lat) > 90 ||
    Math.abs(origin.lng) > 180
  ) {
    return res.status(400).json({ error: 'Gültiger Startpunkt (origin.lat, origin.lng) erforderlich.' });
  }

  if (req.body?.sessionId) {
    await repo.init();
    const session = repo.state.sessions[req.body.sessionId];
    if (session) {
      if (!session.settings?.allowTransitReachability) {
        return res.status(403).json({
          error: 'Die automatische Maximal-Reichweiten-Berechnung ist in diesem Raum deaktiviert.',
        });
      }
      if (Array.isArray(session.settings?.allowedTransitModes)) {
        const roomSet = new Set(session.settings.allowedTransitModes);
        allowedModes = allowedModes.filter((m) => roomSet.has(m));
      }
    }
  }

  try {
    const result = await computeLiveMaxReachability({
      origin,
      durationMinutes,
      allowedModes,
    });
    return res.json(result);
  } catch {
    return res.status(502).json({ error: 'Isochronen-Berechnung fehlgeschlagen.' });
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
