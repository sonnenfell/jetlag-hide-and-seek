import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateJoinCode() {
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return code;
}

function generateId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function generateToken() {
  return crypto.randomBytes(24).toString('hex');
}

export class FileJsonSessionRepository {
  constructor(options = {}) {
    this.inMemory = Boolean(options.inMemory);
    this.filePath = options.filePath || path.resolve(process.cwd(), 'data', 'jetlag-store.json');
    this.loaded = false;
    this.writeQueue = Promise.resolve();
    this.state = {
      sessions: {},
      decksBySession: {},
      preparedPhotosBySession: {},
      playerTokens: {},
      plugins: {},
    };
  }

  async init() {
    if (this.loaded) return;
    this.loaded = true;
    if (this.inMemory) return;
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      this.state = {
        sessions: parsed.sessions || {},
        decksBySession: parsed.decksBySession || {},
        preparedPhotosBySession: parsed.preparedPhotosBySession || {},
        playerTokens: parsed.playerTokens || {},
        plugins: parsed.plugins || {},
      };
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        console.warn('Warnung beim Laden des Session-Speichers:', err.message);
      }
      await this.persist();
    }
  }

  async persist() {
    if (this.inMemory) return;
    const payload = JSON.stringify(this.state, null, 2);
    this.writeQueue = this.writeQueue.then(async () => {
      const dir = path.dirname(this.filePath);
      await fs.mkdir(dir, { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmp, payload, 'utf8');
      await fs.rename(tmp, this.filePath);
    });
    await this.writeQueue;
  }

  resolveViewer(playerToken) {
    if (!playerToken) return null;
    return this.state.playerTokens[playerToken] || null;
  }

  sanitizeSessionForViewer(sessionId, viewerPlayerId = null) {
    const session = this.state.sessions[sessionId];
    if (!session) return null;

    const myDeck =
      viewerPlayerId && this.state.decksBySession[sessionId]
        ? this.state.decksBySession[sessionId][viewerPlayerId] || null
        : null;

    const allPhotos = this.state.preparedPhotosBySession[sessionId] || {};
    const myPreparedPhotos = viewerPlayerId
      ? Object.values(allPhotos).filter((p) => p.ownerId === viewerPlayerId)
      : [];

    return {
      ...structuredClone(session),
      myDeck: myDeck ? structuredClone(myDeck) : null,
      myPreparedPhotos: structuredClone(myPreparedPhotos),
    };
  }

  async createSession(input) {
    await this.init();
    const now = Date.now();
    const sessionId = generateId('ses');
    const hostId = generateId('ply');
    const playerToken = generateToken();

    let joinCode = generateJoinCode();
    const existingCodes = new Set(Object.values(this.state.sessions).map((s) => s.joinCode));
    while (existingCodes.has(joinCode)) {
      joinCode = generateJoinCode();
    }

    const session = {
      id: sessionId,
      joinCode,
      name: String(input.name || 'Jet Lag Runde').trim().slice(0, 80),
      hostId,
      hostName: String(input.hostName || 'Host').trim().slice(0, 50),
      status: 'lobby',
      rulesetId: String(input.rulesetId || 'classic'),
      activePatchIds: Array.isArray(input.activePatchIds) ? input.activePatchIds : [],
      activePluginIds: Array.isArray(input.activePluginIds) ? input.activePluginIds : [],
      region: input.region,
      settings: input.settings,
      players: [
        {
          id: hostId,
          displayName: String(input.hostName || 'Host').trim().slice(0, 50),
          role: 'hider',
          ready: true,
          joinedAt: now,
        },
      ],
      overlays: [],
      questions: [],
      categoryLocks: [],
      hidingEndsAt: null,
      seekingStartedAt: null,
      timeBonusMinutes: 0,
      createdAt: now,
      updatedAt: now,
    };

    this.state.sessions[sessionId] = session;
    this.state.decksBySession[sessionId] = {};
    this.state.preparedPhotosBySession[sessionId] = {};
    this.state.playerTokens[playerToken] = { sessionId, playerId: hostId };
    await this.persist();

    return {
      session: this.sanitizeSessionForViewer(sessionId, hostId),
      credentials: { sessionId, playerId: hostId, playerToken },
    };
  }

  async joinSession(input) {
    await this.init();
    const normalizedCode = String(input.joinCode || '').trim().toUpperCase();
    const session = Object.values(this.state.sessions).find(
      (s) => s.joinCode === normalizedCode
    );
    if (!session) {
      const err = new Error(`Kein Raum mit Einladungs-Code "${normalizedCode}" gefunden.`);
      err.statusCode = 404;
      throw err;
    }

    if (session.status !== 'lobby' && input.role !== 'spectator') {
      const err = new Error('Das Spiel läuft bereits – Beitritt vor Spielstart möglich oder als Zuschauer.');
      err.statusCode = 409;
      throw err;
    }

    const displayName = String(input.displayName || '').trim().slice(0, 50);
    if (!displayName) {
      const err = new Error('Bitte einen Spielernamen angeben.');
      err.statusCode = 400;
      throw err;
    }

    if (session.players.length >= 16) {
      const err = new Error('Der Raum ist voll (max. 16 Spieler).');
      err.statusCode = 409;
      throw err;
    }

    const now = Date.now();
    const playerId = generateId('ply');
    const playerToken = generateToken();
    const role = ['hider', 'seeker', 'spectator'].includes(input.role)
      ? input.role
      : 'seeker';

    session.players.push({
      id: playerId,
      displayName,
      role,
      ready: false,
      joinedAt: now,
    });
    session.updatedAt = now;
    this.state.playerTokens[playerToken] = { sessionId: session.id, playerId };
    await this.persist();

    return {
      session: this.sanitizeSessionForViewer(session.id, playerId),
      credentials: { sessionId: session.id, playerId, playerToken },
    };
  }

  async getSession(sessionId, playerToken) {
    await this.init();
    const session = this.state.sessions[sessionId];
    if (!session) return null;
    const viewer = this.resolveViewer(playerToken);
    const viewerId = viewer && viewer.sessionId === sessionId ? viewer.playerId : null;
    return this.sanitizeSessionForViewer(sessionId, viewerId);
  }

  async updateSession(sessionId, playerToken, patch) {
    await this.init();
    const viewer = this.resolveViewer(playerToken);
    const session = this.state.sessions[sessionId];
    if (!session) {
      const err = new Error('Raum nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }
    if (!viewer || viewer.sessionId !== sessionId || viewer.playerId !== session.hostId) {
      const err = new Error('Nur der Host darf Raumeinstellungen ändern.');
      err.statusCode = 403;
      throw err;
    }

    if (typeof patch.name === 'string' && patch.name.trim()) {
      session.name = patch.name.trim().slice(0, 80);
    }
    if (typeof patch.rulesetId === 'string') {
      session.rulesetId = patch.rulesetId;
    }
    if (Array.isArray(patch.activePatchIds)) {
      session.activePatchIds = patch.activePatchIds;
    }
    if (Array.isArray(patch.activePluginIds)) {
      session.activePluginIds = patch.activePluginIds;
    }
    if (patch.region) {
      session.region = patch.region;
    }
    if (patch.settings) {
      session.settings = patch.settings;
    }
    session.updatedAt = Date.now();
    await this.persist();
    return this.sanitizeSessionForViewer(sessionId, viewer.playerId);
  }

  async updatePlayerState(sessionId, playerToken, update) {
    await this.init();
    const viewer = this.resolveViewer(playerToken);
    const session = this.state.sessions[sessionId];
    if (!session) {
      const err = new Error('Raum nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }
    if (!viewer || viewer.sessionId !== sessionId) {
      const err = new Error('Ungültiges Spieler-Token.');
      err.statusCode = 401;
      throw err;
    }
    const player = session.players.find((p) => p.id === viewer.playerId);
    if (!player) {
      const err = new Error('Spieler nicht im Raum.');
      err.statusCode = 404;
      throw err;
    }
    if (update.role && ['hider', 'seeker', 'spectator'].includes(update.role)) {
      player.role = update.role;
    }
    if (typeof update.ready === 'boolean') {
      player.ready = update.ready;
    }
    session.updatedAt = Date.now();
    await this.persist();
    return this.sanitizeSessionForViewer(sessionId, viewer.playerId);
  }

  async transitionStatus(sessionId, playerToken, nextStatus) {
    await this.init();
    const viewer = this.resolveViewer(playerToken);
    const session = this.state.sessions[sessionId];
    if (!session) {
      const err = new Error('Raum nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }
    if (!viewer || viewer.sessionId !== sessionId || viewer.playerId !== session.hostId) {
      const err = new Error('Nur der Host darf die Spielphase wechseln.');
      err.statusCode = 403;
      throw err;
    }
    const allowed = ['lobby', 'drafting', 'hiding', 'seeking', 'finished'];
    if (!allowed.includes(nextStatus)) {
      const err = new Error(`Ungültiger Spielstatus: ${nextStatus}`);
      err.statusCode = 400;
      throw err;
    }

    const now = Date.now();
    session.status = nextStatus;
    if (nextStatus === 'hiding') {
      session.hidingEndsAt = now + (session.settings?.hidingTimeMinutes || 45) * 60 * 1000;
    }
    if (nextStatus === 'seeking' && !session.seekingStartedAt) {
      session.seekingStartedAt = now;
    }
    session.updatedAt = now;
    await this.persist();
    return this.sanitizeSessionForViewer(sessionId, viewer.playerId);
  }

  async listPlugins() {
    await this.init();
    return Object.values(this.state.plugins).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async savePlugin(manifest, playerToken, authorName) {
    await this.init();
    const now = Date.now();
    const viewer = this.resolveViewer(playerToken);
    const existing = this.state.plugins[manifest.id];
    const ownerId = viewer?.playerId || existing?.ownerId || 'community';

    const record = {
      id: manifest.id,
      ownerId,
      authorName: authorName || manifest.author || 'Community',
      isPublic: true,
      manifest,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    this.state.plugins[manifest.id] = record;
    await this.persist();
    return structuredClone(record);
  }

  async addOverlay(sessionId, playerToken, input) {
    await this.init();
    const viewer = this.resolveViewer(playerToken);
    const session = this.state.sessions[sessionId];
    if (!session) {
      const err = new Error('Raum nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }
    if (!viewer || viewer.sessionId !== sessionId) {
      const err = new Error('Bitte zuerst dem Raum beitreten.');
      err.statusCode = 401;
      throw err;
    }
    const geoJsonString = String(input.geoJsonString || '');
    if (!geoJsonString || geoJsonString.length > 150000) {
      const err = new Error('Ungültige Overlay-Geometrie.');
      err.statusCode = 400;
      throw err;
    }

    const overlay = {
      id: generateId('ovl'),
      sessionId,
      ownerId: viewer.playerId,
      type: input.type || 'manual_polygon',
      label: String(input.label || 'Kartenoverlay').slice(0, 140),
      source: input.source === 'auto' ? 'auto' : 'manual',
      questionId: input.questionId || undefined,
      geoJsonString,
      style: {
        color: input.style?.color || '#e63946',
        hatch: Boolean(input.style?.hatch),
        opacity: typeof input.style?.opacity === 'number' ? input.style.opacity : 0.35,
      },
      visible: input.visible !== false,
      createdAt: Date.now(),
    };

    session.overlays.push(overlay);
    session.updatedAt = Date.now();
    await this.persist();
    return structuredClone(overlay);
  }

  async updateOverlay(sessionId, playerToken, overlayId, patch) {
    await this.init();
    const viewer = this.resolveViewer(playerToken);
    const session = this.state.sessions[sessionId];
    if (!session) {
      const err = new Error('Raum nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }
    if (!viewer || viewer.sessionId !== sessionId) {
      const err = new Error('Ungültiges Spieler-Token.');
      err.statusCode = 401;
      throw err;
    }
    const overlay = session.overlays.find((o) => o.id === overlayId);
    if (!overlay) {
      const err = new Error('Overlay nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }
    if (typeof patch.visible === 'boolean') overlay.visible = patch.visible;
    if (typeof patch.label === 'string' && patch.label.trim()) {
      overlay.label = patch.label.trim().slice(0, 140);
    }
    session.updatedAt = Date.now();
    await this.persist();
    return structuredClone(overlay);
  }

  async deleteOverlay(sessionId, playerToken, overlayId) {
    await this.init();
    const viewer = this.resolveViewer(playerToken);
    const session = this.state.sessions[sessionId];
    if (!session) {
      const err = new Error('Raum nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }
    if (!viewer || viewer.sessionId !== sessionId) {
      const err = new Error('Ungültiges Spieler-Token.');
      err.statusCode = 401;
      throw err;
    }
    const idx = session.overlays.findIndex((o) => o.id === overlayId);
    if (idx === -1) {
      const err = new Error('Overlay nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }
    session.overlays.splice(idx, 1);
    session.updatedAt = Date.now();
    await this.persist();
    return { deleted: true, id: overlayId };
  }
}
