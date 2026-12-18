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

  requireMember(sessionId, playerToken) {
    const viewer = this.resolveViewer(playerToken);
    const session = this.state.sessions[sessionId];
    if (!session) {
      const err = new Error('Raum nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }
    if (!viewer || viewer.sessionId !== sessionId) {
      const err = new Error('Bitte zuerst diesem Raum beitreten.');
      err.statusCode = 401;
      throw err;
    }
    const player = session.players.find((p) => p.id === viewer.playerId);
    if (!player) {
      const err = new Error('Spieler nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }
    return { session, player, viewer };
  }

  getOrCreateDeck(sessionId, playerId, fallbackPool = []) {
    if (!this.state.decksBySession[sessionId]) {
      this.state.decksBySession[sessionId] = {};
    }
    let deck = this.state.decksBySession[sessionId][playerId];
    if (!deck) {
      deck = {
        playerId,
        sessionId,
        draftSubmitted: false,
        draftPowerTotal: 0,
        drawPile: structuredClone(fallbackPool),
        hand: [],
        discardPile: [],
        pendingDraw: null,
        activeCurses: [],
        earnedTimeBonusMinutes: 0,
        updatedAt: Date.now(),
      };
      this.state.decksBySession[sessionId][playerId] = deck;
    }
    return deck;
  }

  drawIntoDeck(deck, count, fallbackPool = []) {
    const drawn = [];
    for (let i = 0; i < count; i += 1) {
      if (deck.drawPile.length === 0 && deck.discardPile.length > 0) {
        deck.drawPile = deck.discardPile.splice(0, deck.discardPile.length);
      }
      if (deck.drawPile.length === 0 && fallbackPool.length > 0) {
        deck.drawPile = structuredClone(fallbackPool);
      }
      if (deck.drawPile.length === 0) break;
      const idx = crypto.randomInt(0, deck.drawPile.length);
      const [card] = deck.drawPile.splice(idx, 1);
      drawn.push(card);
    }
    return drawn;
  }

  async submitDeckDraft(sessionId, playerToken, input) {
    await this.init();
    const { session, player } = this.requireMember(sessionId, playerToken);
    const cards = Array.isArray(input.cards) ? input.cards : [];
    const totalPower = cards.reduce((sum, c) => sum + Number(c.powerCost || 0), 0);

    if (session.settings?.draftMode?.enabled && input.draftSubmitted !== false) {
      const maxPower = session.settings.draftMode.maxDeckPower;
      const minCards = session.settings.draftMode.minCards || 1;
      const maxCards = session.settings.draftMode.maxCards || 40;
      if (totalPower > maxPower) {
        const err = new Error(`Draft-Budget überschritten (${totalPower} / ${maxPower}).`);
        err.statusCode = 400;
        throw err;
      }
      if (cards.length < minCards || cards.length > maxCards) {
        const err = new Error(`Deckgröße muss zwischen ${minCards} und ${maxCards} Karten liegen.`);
        err.statusCode = 400;
        throw err;
      }
    }

    const deck = this.getOrCreateDeck(sessionId, player.id, cards);
    deck.drawPile = structuredClone(cards);
    deck.hand = [];
    deck.discardPile = [];
    deck.pendingDraw = null;
    deck.draftPowerTotal = totalPower;
    deck.draftSubmitted = input.draftSubmitted !== false;
    deck.updatedAt = Date.now();
    session.updatedAt = Date.now();
    await this.persist();
    return structuredClone(deck);
  }

  async drawCardsForPlayer(sessionId, playerToken, input) {
    await this.init();
    const { session, player } = this.requireMember(sessionId, playerToken);
    const count = Math.min(Math.max(Number(input.count) || 1, 1), 10);
    const keepCount = Math.min(Math.max(Number(input.keepCount) || 1, 1), count);
    const fallbackPool = Array.isArray(input.fallbackPool) ? input.fallbackPool : [];
    const deck = this.getOrCreateDeck(sessionId, player.id, fallbackPool);

    const drawn = this.drawIntoDeck(deck, count, fallbackPool);
    if (drawn.length === 0) {
      const err = new Error('Keine Karten im Nachziehstapel. Bitte zuerst Deck initialisieren oder draften.');
      err.statusCode = 400;
      throw err;
    }

    if (keepCount >= drawn.length) {
      deck.hand.push(...drawn);
      deck.pendingDraw = null;
    } else {
      deck.pendingDraw = { cards: drawn, keepCount };
    }
    deck.updatedAt = Date.now();
    await this.persist();
    return structuredClone(deck);
  }

  async keepPendingCards(sessionId, playerToken, instanceIds) {
    await this.init();
    const { session, player } = this.requireMember(sessionId, playerToken);
    const deck = this.getOrCreateDeck(sessionId, player.id);
    if (!deck.pendingDraw) {
      const err = new Error('Keine offene Kartenauswahl vorhanden.');
      err.statusCode = 400;
      throw err;
    }
    const keepSet = new Set(Array.isArray(instanceIds) ? instanceIds : []);
    if (keepSet.size === 0 || keepSet.size > deck.pendingDraw.keepCount) {
      const err = new Error(`Bitte 1 bis ${deck.pendingDraw.keepCount} Karte(n) behalten.`);
      err.statusCode = 400;
      throw err;
    }

    const kept = [];
    const discarded = [];
    for (const card of deck.pendingDraw.cards) {
      if (keepSet.has(card.instanceId)) kept.push(card);
      else discarded.push(card);
    }

    const handLimit = session.settings?.handLimit || 6;
    if (deck.hand.length + kept.length > handLimit + 2) {
      const err = new Error(`Handlimit überschritten (max. ${handLimit}). Bitte zuerst Karten abwerfen.`);
      err.statusCode = 400;
      throw err;
    }

    deck.hand.push(...kept);
    deck.discardPile.push(...discarded);
    deck.pendingDraw = null;
    deck.updatedAt = Date.now();
    await this.persist();
    return structuredClone(deck);
  }

  async playCardFromHand(sessionId, playerToken, input) {
    await this.init();
    const { session, player } = this.requireMember(sessionId, playerToken);
    const deck = this.getOrCreateDeck(sessionId, player.id);
    const idx = deck.hand.findIndex((c) => c.instanceId === input.instanceId);
    if (idx === -1) {
      const err = new Error('Karte nicht auf der Hand gefunden.');
      err.statusCode = 404;
      throw err;
    }

    const [card] = deck.hand.splice(idx, 1);
    const now = Date.now();

    if (card.kind === 'time_bonus' || card.effectKey === 'time_bonus') {
      const mult = session.settings?.timeBonusMultiplier || 1;
      const bonus = Math.max(1, Math.round((card.minutesBonus || 5) * mult));
      deck.earnedTimeBonusMinutes += bonus;
      session.timeBonusMinutes += bonus;
    } else if (card.kind === 'curse' || card.effectKey === 'curse') {
      const mult = session.settings?.curseDurationMultiplier || 1;
      const mins = Math.max(1, Math.round((card.curseMinutes || 15) * mult));
      deck.activeCurses.push({
        id: generateId('crs'),
        cardId: card.cardId,
        name: card.name,
        description: card.description,
        activatedAt: now,
        expiresAt: now + mins * 60000,
      });
    } else if (card.effectKey === 'hand_plus_one') {
      session.settings.handLimit = (session.settings.handLimit || 6) + 1;
    } else if (card.effectKey === 'duplicate' && input.duplicateCardId) {
      const target = deck.hand.find((c) => c.instanceId === input.duplicateCardId);
      if (target) {
        deck.hand.push({
          ...structuredClone(target),
          instanceId: `${target.cardId}__dup_${crypto.randomBytes(3).toString('hex')}`,
        });
      }
    } else if (card.effectKey === 'discard_draw') {
      const dropIds = new Set(Array.isArray(input.discardIds) ? input.discardIds : []);
      let dropped = 0;
      deck.hand = deck.hand.filter((c) => {
        if (dropIds.has(c.instanceId) && dropped < 2) {
          deck.discardPile.push(c);
          dropped += 1;
          return false;
        }
        return true;
      });
      const replacements = this.drawIntoDeck(deck, Math.max(1, dropped));
      deck.hand.push(...replacements);
    }

    deck.discardPile.push(card);
    deck.updatedAt = now;
    session.updatedAt = now;
    await this.persist();
    return {
      deck: structuredClone(deck),
      session: this.sanitizeSessionForViewer(sessionId, player.id),
    };
  }

  async discardCardsFromHand(sessionId, playerToken, instanceIds) {
    await this.init();
    const { player } = this.requireMember(sessionId, playerToken);
    const deck = this.getOrCreateDeck(sessionId, player.id);
    const dropSet = new Set(Array.isArray(instanceIds) ? instanceIds : []);
    deck.hand = deck.hand.filter((c) => {
      if (dropSet.has(c.instanceId)) {
        deck.discardPile.push(c);
        return false;
      }
      return true;
    });
    deck.updatedAt = Date.now();
    await this.persist();
    return structuredClone(deck);
  }

  async askQuestion(sessionId, playerToken, input) {
    await this.init();
    const { session, player } = this.requireMember(sessionId, playerToken);
    const now = Date.now();
    const category = String(input.category || 'radar');

    session.categoryLocks = (session.categoryLocks || []).filter((l) => l.lockedUntil > now);
    const activeLock = session.categoryLocks.find((l) => l.category === category);
    if (activeLock) {
      const minsLeft = Math.max(1, Math.ceil((activeLock.lockedUntil - now) / 60000));
      const err = new Error(
        `Kategorie "${category}" ist durch ein Veto noch ${minsLeft} Min. gesperrt.`
      );
      err.statusCode = 409;
      throw err;
    }

    const question = {
      id: generateId('qst'),
      sessionId,
      askedById: player.id,
      askedByName: player.displayName,
      category,
      prompt: String(input.prompt || '').trim().slice(0, 400),
      paramsJson: typeof input.paramsJson === 'string' ? input.paramsJson.slice(0, 8000) : '{}',
      costDraw: Math.max(0, Number(input.costDraw ?? 2)),
      costKeep: Math.max(0, Number(input.costKeep ?? 1)),
      status: 'open',
      answerPhotoIsPrepared: false,
      answerPhotoCapturedAt: null,
      createdAt: now,
    };

    session.questions.unshift(question);
    session.updatedAt = now;
    await this.persist();
    return structuredClone(question);
  }

  async answerQuestion(sessionId, playerToken, questionId, input) {
    await this.init();
    const { session, player } = this.requireMember(sessionId, playerToken);
    const question = session.questions.find((q) => q.id === questionId);
    if (!question) {
      const err = new Error('Frage nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }

    const now = Date.now();
    question.status = 'answered';
    question.answeredById = player.id;
    question.answeredAt = now;
    if (typeof input.answerText === 'string') {
      question.answerText = input.answerText.slice(0, 600);
    }
    if (typeof input.answerBoolean === 'boolean') {
      question.answerBoolean = input.answerBoolean;
    }

    if (input.preparedPhotoId) {
      const photos = this.state.preparedPhotosBySession[sessionId] || {};
      const photo = photos[input.preparedPhotoId];
      if (!photo || photo.ownerId !== player.id) {
        const err = new Error('Vorbereitetes Foto nicht gefunden oder nicht berechtigt.');
        err.statusCode = 404;
        throw err;
      }
      photo.usedInQuestionId = question.id;
      question.answerPhotoDataUrl = photo.dataUrl;
      question.answerPhotoIsPrepared = true;
      question.answerPhotoCapturedAt = photo.capturedAt;
      question.answerPhotoWeatherNote = photo.weatherNote;
    } else if (typeof input.answerPhotoDataUrl === 'string' && input.answerPhotoDataUrl) {
      if (input.answerPhotoDataUrl.length > 260000) {
        const err = new Error('Foto zu groß (max. ~250 KB nach Komprimierung).');
        err.statusCode = 400;
        throw err;
      }
      question.answerPhotoDataUrl = input.answerPhotoDataUrl;
      question.answerPhotoIsPrepared = Boolean(input.answerPhotoIsPrepared);
      question.answerPhotoCapturedAt =
        typeof input.answerPhotoCapturedAt === 'number' ? input.answerPhotoCapturedAt : now;
      question.answerPhotoWeatherNote =
        typeof input.answerPhotoWeatherNote === 'string' ? input.answerPhotoWeatherNote : '';
    }

    // Automatically draw question reward cards for the answering hider
    const fallbackPool = Array.isArray(input.fallbackPool) ? input.fallbackPool : [];
    const deck = this.getOrCreateDeck(sessionId, player.id, fallbackPool);
    if (question.costDraw > 0) {
      const drawn = this.drawIntoDeck(deck, question.costDraw, fallbackPool);
      if (drawn.length > 0) {
        if (question.costKeep >= drawn.length) {
          deck.hand.push(...drawn);
          deck.pendingDraw = null;
        } else {
          deck.pendingDraw = { cards: drawn, keepCount: Math.max(1, question.costKeep) };
        }
        deck.updatedAt = now;
      }
    }

    if (input.autoOverlay && session.settings?.overlayMode === 'auto') {
      session.overlays.push({
        id: generateId('ovl'),
        sessionId,
        ownerId: player.id,
        type: input.autoOverlay.type || 'clue_pin',
        label: String(input.autoOverlay.label || question.prompt).slice(0, 140),
        source: 'auto',
        questionId: question.id,
        geoJsonString: String(input.autoOverlay.geoJsonString || ''),
        style: input.autoOverlay.style || { color: '#e63946', hatch: true, opacity: 0.35 },
        visible: true,
        createdAt: now,
      });
    }

    session.updatedAt = now;
    await this.persist();
    return this.sanitizeSessionForViewer(sessionId, player.id);
  }

  async vetoQuestion(sessionId, playerToken, questionId, input = {}) {
    await this.init();
    const { session, player } = this.requireMember(sessionId, playerToken);
    const question = session.questions.find((q) => q.id === questionId);
    if (!question) {
      const err = new Error('Frage nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }

    const now = Date.now();
    question.status = 'vetoed';
    question.answeredById = player.id;
    question.answeredAt = now;
    question.answerText = 'Durch Veto abgelehnt.';

    const fallbackPool = Array.isArray(input.fallbackPool) ? input.fallbackPool : [];
    const deck = this.getOrCreateDeck(sessionId, player.id, fallbackPool);

    // Consume veto card from hand if present
    const vetoIdx = deck.hand.findIndex((c) => c.effectKey === 'veto');
    if (vetoIdx !== -1) {
      const [used] = deck.hand.splice(vetoIdx, 1);
      deck.discardPile.push(used);
    }

    if (session.settings?.vetoLocksCategory && (session.settings?.vetoCooldownMinutes || 0) > 0) {
      const lockMins = session.settings.vetoCooldownMinutes;
      session.categoryLocks = (session.categoryLocks || []).filter(
        (l) => l.category !== question.category
      );
      session.categoryLocks.push({
        category: question.category,
        lockedUntil: now + lockMins * 60000,
        reason: `Stärkeres Veto (${lockMins} Min. Sperre)`,
      });
    }

    if ((session.settings?.vetoBonusDraw || 0) > 0) {
      const bonus = this.drawIntoDeck(deck, session.settings.vetoBonusDraw, fallbackPool);
      deck.hand.push(...bonus);
    }

    deck.updatedAt = now;
    session.updatedAt = now;
    await this.persist();
    return this.sanitizeSessionForViewer(sessionId, player.id);
  }

  async randomizeQuestion(sessionId, playerToken, questionId, input = {}) {
    await this.init();
    const { session, player } = this.requireMember(sessionId, playerToken);
    const question = session.questions.find((q) => q.id === questionId);
    if (!question) {
      const err = new Error('Frage nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }

    const now = Date.now();
    question.status = 'randomized';
    if (typeof input.nextPrompt === 'string' && input.nextPrompt.trim()) {
      question.prompt = input.nextPrompt.trim().slice(0, 400);
      question.status = 'open';
    }
    const deck = this.getOrCreateDeck(sessionId, player.id);
    const randIdx = deck.hand.findIndex((c) => c.effectKey === 'randomize');
    if (randIdx !== -1) {
      const [used] = deck.hand.splice(randIdx, 1);
      deck.discardPile.push(used);
    }
    deck.updatedAt = now;
    session.updatedAt = now;
    await this.persist();
    return this.sanitizeSessionForViewer(sessionId, player.id);
  }

  async addPreparedPhoto(sessionId, playerToken, input) {
    await this.init();
    const { session, player } = this.requireMember(sessionId, playerToken);
    const dataUrl = String(input.dataUrl || '');
    if (!dataUrl.startsWith('data:image/') || dataUrl.length > 260000) {
      const err = new Error('Ungültiges oder zu großes Bild (max. ~250 KB).');
      err.statusCode = 400;
      throw err;
    }

    if (!this.state.preparedPhotosBySession[sessionId]) {
      this.state.preparedPhotosBySession[sessionId] = {};
    }

    const now = Date.now();
    const photo = {
      id: generateId('pht'),
      sessionId,
      ownerId: player.id,
      category: String(input.category || 'photo').slice(0, 60),
      label: String(input.label || 'Vorbereitetes Foto').slice(0, 120),
      dataUrl,
      capturedAt: typeof input.capturedAt === 'number' ? input.capturedAt : now,
      captureSource: ['exif', 'file_mtime', 'clock'].includes(input.captureSource)
        ? input.captureSource
        : 'clock',
      weatherNote: String(input.weatherNote || '').slice(0, 200),
      usedInQuestionId: null,
      createdAt: now,
    };

    this.state.preparedPhotosBySession[sessionId][photo.id] = photo;
    session.updatedAt = now;
    await this.persist();
    return structuredClone(photo);
  }

  async deletePreparedPhoto(sessionId, playerToken, photoId) {
    await this.init();
    const { player } = this.requireMember(sessionId, playerToken);
    const map = this.state.preparedPhotosBySession[sessionId] || {};
    const photo = map[photoId];
    if (!photo || photo.ownerId !== player.id) {
      const err = new Error('Vorbereitetes Foto nicht gefunden.');
      err.statusCode = 404;
      throw err;
    }
    delete map[photoId];
    await this.persist();
    return { deleted: true, id: photoId };
  }
}
