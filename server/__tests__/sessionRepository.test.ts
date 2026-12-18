import { describe, expect, it } from 'vitest';
import { FileJsonSessionRepository } from '../../server/store/FileJsonSessionRepository.js';

describe('FileJsonSessionRepository (In-Memory mode)', () => {
  const sampleRegion = {
    presetId: 'berlin',
    name: 'Berlin',
    center: { lat: 52.52, lng: 13.405 },
    radiusKm: 22,
    bounds: { south: 52.3, west: 13.1, north: 52.7, east: 13.7 },
    suggestedStart: {
      name: 'Berlin Hauptbahnhof',
      position: { lat: 52.525, lng: 13.369 },
      reason: 'Zentraler Knoten',
    },
    scaleTier: 'medium' as const,
  };

  const sampleSettings = {
    hidingTimeMinutes: 56,
    endgameRadiusMeters: 300,
    overlayMode: 'auto' as const,
    allowTransitReachability: true,
    allowedTransitModes: ['rail', 'sbahn', 'ubahn'],
    draftMode: { enabled: false, maxDeckPower: 45, minCards: 10, maxCards: 24 },
    handLimit: 6,
    vetoCooldownMinutes: 15,
    vetoLocksCategory: true,
    vetoBonusDraw: 1,
    curseDurationMultiplier: 1,
    timeBonusMultiplier: 1,
    allowPhotoQuestions: true,
  };

  it('creates a session, generates a 6-char join code, lets seekers join, and enforces host permissions', async () => {
    const repo = new FileJsonSessionRepository({ inMemory: true });
    const created = await repo.createSession({
      name: 'Testrunde Berlin',
      hostName: 'Alex',
      rulesetId: 'classic',
      activePatchIds: ['patch.stronger_veto'],
      activePluginIds: [],
      region: sampleRegion,
      settings: sampleSettings,
    });

    expect(created.session.joinCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(created.session.players).toHaveLength(1);

    const joined = await repo.joinSession({
      joinCode: created.session.joinCode,
      displayName: 'Sam',
      role: 'seeker',
    });

    expect(joined.session.players).toHaveLength(2);
    expect(joined.session.players[1].role).toBe('seeker');

    await expect(
      repo.transitionStatus(created.session.id, joined.credentials.playerToken, 'hiding')
    ).rejects.toThrow(/Host/);

    const started = await repo.transitionStatus(
      created.session.id,
      created.credentials.playerToken,
      'hiding'
    );
    expect(started.status).toBe('hiding');
    expect(started.hidingEndsAt).toBeGreaterThan(Date.now());
  });
});
