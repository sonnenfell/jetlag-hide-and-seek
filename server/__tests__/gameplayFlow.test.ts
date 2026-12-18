import { describe, expect, it } from 'vitest';
import { FileJsonSessionRepository } from '../store/FileJsonSessionRepository.js';
import { createDefaultPluginKernel } from '../../src/core/plugins/builtins';
import {
  autoFillBalancedDraft,
  buildDraftDeckInstances,
} from '../../src/core/game/deckEngine';

describe('Server Gameplay Integration (Stronger Vetos & Prepared Photos)', () => {
  const kernel = createDefaultPluginKernel();
  const region = {
    presetId: 'berlin',
    name: 'Berlin',
    center: { lat: 52.52, lng: 13.405 },
    radiusKm: 20,
    bounds: { south: 52.3, west: 13.1, north: 52.7, east: 13.7 },
    suggestedStart: { name: 'Hbf', position: { lat: 52.525, lng: 13.369 }, reason: 'Zentral' },
    scaleTier: 'medium' as const,
  };

  it('locks question category and grants bonus draw when Stronger Vetos patch is active', async () => {
    const repo = new FileJsonSessionRepository({ inMemory: true });
    const config = kernel.resolveGameConfiguration({
      rulesetId: 'classic',
      activePatchIds: ['patch.stronger_veto'],
      regionRadiusKm: 20,
    });

    const host = await repo.createSession({
      name: 'Veto-Test',
      hostName: 'Hider',
      rulesetId: 'classic',
      activePatchIds: ['patch.stronger_veto'],
      activePluginIds: [],
      region,
      settings: config.recommendedSettings,
    });
    const seeker = await repo.joinSession({
      joinCode: host.session.joinCode,
      displayName: 'Seeker',
      role: 'seeker',
    });

    const q = await repo.askQuestion(host.session.id, seeker.credentials.playerToken, {
      category: 'radar',
      prompt: 'Radar 5km?',
      costDraw: 2,
      costKeep: 1,
    });

    const pool = buildDraftDeckInstances(
      autoFillBalancedDraft(config.cards, config.recommendedSettings.draftMode),
      config.cards
    );

    const afterVeto = await repo.vetoQuestion(host.session.id, host.credentials.playerToken, q.id, {
      fallbackPool: pool,
    });

    expect(afterVeto.categoryLocks).toHaveLength(1);
    expect(afterVeto.categoryLocks[0].category).toBe('radar');
    expect(afterVeto.myDeck?.hand.length).toBeGreaterThanOrEqual(1);

    await expect(
      repo.askQuestion(host.session.id, seeker.credentials.playerToken, {
        category: 'radar',
        prompt: 'Nochmal Radar?',
        costDraw: 2,
        costKeep: 1,
      })
    ).rejects.toThrow(/gesperrt/);
  });

  it('keeps prepared photos private until answered and exposes capture timestamp to seekers', async () => {
    const repo = new FileJsonSessionRepository({ inMemory: true });
    const config = kernel.resolveGameConfiguration({
      rulesetId: 'classic',
      activePatchIds: [],
      regionRadiusKm: 20,
    });

    const host = await repo.createSession({
      name: 'Photo-Test',
      hostName: 'Hider',
      rulesetId: 'classic',
      activePatchIds: [],
      activePluginIds: [],
      region,
      settings: config.recommendedSettings,
    });
    const seeker = await repo.joinSession({
      joinCode: host.session.joinCode,
      displayName: 'Seeker',
      role: 'seeker',
    });

    const capturedAt = Date.now() - 45 * 60_000;
    const prep = await repo.addPreparedPhoto(host.session.id, host.credentials.playerToken, {
      category: 'photo_sky_horizon',
      label: 'Himmel über Kreuzberg',
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      capturedAt,
      captureSource: 'exif',
      weatherNote: 'Klarer Himmel, 14 °C, Tageslicht',
    });

    // Seeker must NOT see unused prepared photos of the hider
    const seekerViewBefore = await repo.getSession(host.session.id, seeker.credentials.playerToken);
    expect(seekerViewBefore?.myPreparedPhotos).toEqual([]);

    const q = await repo.askQuestion(host.session.id, seeker.credentials.playerToken, {
      category: 'photo',
      prompt: 'Foto Richtung Himmel',
      costDraw: 1,
      costKeep: 1,
    });

    await repo.answerQuestion(host.session.id, host.credentials.playerToken, q.id, {
      preparedPhotoId: prep.id,
      answerText: 'Hier mein Himmelsfoto',
    });

    const seekerViewAfter = await repo.getSession(host.session.id, seeker.credentials.playerToken);
    const answered = seekerViewAfter?.questions.find((x: { id: string }) => x.id === q.id);
    expect(answered.answerPhotoIsPrepared).toBe(true);
    expect(answered.answerPhotoCapturedAt).toBe(capturedAt);
    expect(answered.answerPhotoWeatherNote).toContain('Klarer Himmel');
  });
});
