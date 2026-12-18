import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../server.js';
import { createDefaultPluginKernel } from '../../src/core/plugins/builtins';
import { buildRegionFromPreset } from '../../src/core/game/regionScaler';
import { autoFillBalancedDraft, buildDraftDeckInstances } from '../../src/core/game/deckEngine';

let server: http.Server;
let baseUrl = '';

async function req(path: string, init?: RequestInit) {
  const res = await fetch(`${baseUrl}${path}`, init);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('HTTP End-to-End API Flow', () => {
  it('supports full session, draft, stronger veto, prepared photo, overlay, transit reachability, and plugin workflow', async () => {
    const health = await req('/api/health');
    expect(health.status).toBe(200);
    expect(health.data.ok).toBe(true);
    expect(health.data.version).toBe('1.0.0');

    const kernel = createDefaultPluginKernel();
    const berlin = kernel.listRegions().find((r) => r.id === 'berlin')!;
    const region = buildRegionFromPreset(berlin);
    const config = kernel.resolveGameConfiguration({
      rulesetId: 'classic',
      activePatchIds: ['patch.stronger_veto', 'patch.auto_overlay_clues'],
      regionRadiusKm: region.radiusKm,
      baseSettings: {
        overlayMode: 'auto',
        allowTransitReachability: true,
        draftMode: { enabled: true, maxDeckPower: 40, minCards: 8, maxCards: 20 },
      },
    });

    // 1. Create room
    const created = await req('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'E2E Berlin',
        hostName: 'Host',
        rulesetId: 'classic',
        activePatchIds: ['patch.stronger_veto', 'patch.auto_overlay_clues'],
        activePluginIds: kernel.listManifests().map((m) => m.id),
        region,
        settings: config.recommendedSettings,
      }),
    });
    expect(created.status).toBe(201);
    const { session, credentials: hostCred } = created.data;
    expect(session.joinCode).toMatch(/^[A-Z0-9]{6}$/);

    // 2. Seeker joins
    const joined = await req('/api/sessions/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        joinCode: session.joinCode,
        displayName: 'Sucher',
        role: 'seeker',
      }),
    });
    expect(joined.status).toBe(200);
    const seekerCred = joined.data.credentials;

    // 3. Draft deck submission within budget
    const counts = autoFillBalancedDraft(config.cards, config.recommendedSettings.draftMode);
    const draftCards = buildDraftDeckInstances(counts, config.cards);
    const draftRes = await req(`/api/sessions/${session.id}/deck/draft`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Player-Token': hostCred.playerToken,
      },
      body: JSON.stringify({ cards: draftCards, draftSubmitted: true }),
    });
    expect(draftRes.status).toBe(200);
    expect(draftRes.data.deck.draftSubmitted).toBe(true);

    // 4. Prepared photo upload & answer with timestamp transparency
    const capturedAt = Date.now() - 25 * 60_000;
    const photoRes = await req(`/api/sessions/${session.id}/prepared-photos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Player-Token': hostCred.playerToken,
      },
      body: JSON.stringify({
        category: 'photo_tallest',
        label: 'Fernsehturm',
        dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        capturedAt,
        captureSource: 'exif',
        weatherNote: 'Klar, 10 °C',
      }),
    });
    expect(photoRes.status).toBe(201);

    const askPhoto = await req(`/api/sessions/${session.id}/questions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Player-Token': seekerCred.playerToken,
      },
      body: JSON.stringify({
        category: 'photo',
        prompt: 'Höchstes Gebäude?',
        costDraw: 1,
        costKeep: 1,
      }),
    });
    expect(askPhoto.status).toBe(201);

    const ansPhoto = await req(
      `/api/sessions/${session.id}/questions/${askPhoto.data.question.id}/answer`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Player-Token': hostCred.playerToken,
        },
        body: JSON.stringify({
          preparedPhotoId: photoRes.data.photo.id,
          answerText: 'Siehe Bild',
        }),
      }
    );
    expect(ansPhoto.status).toBe(200);
    const seekerFetch = await req(`/api/sessions/${session.id}`, {
      headers: { 'X-Player-Token': seekerCred.playerToken },
    });
    const answeredQ = seekerFetch.data.questions.find(
      (q: { id: string }) => q.id === askPhoto.data.question.id
    );
    expect(answeredQ.answerPhotoIsPrepared).toBe(true);
    expect(answeredQ.answerPhotoCapturedAt).toBe(capturedAt);

    // 5. Transit reachability allowed in room
    const reachRes = await req('/api/transit/reachability', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: session.id,
        origin: region.suggestedStart.position,
        durationMinutes: 30,
        allowedModes: ['rail', 'regional', 'sbahn'],
      }),
    });
    expect(reachRes.status).toBe(200);
    expect(reachRes.data.areaKm2).toBeGreaterThan(10);

    // 6. Save & list custom plugin
    const savePluginRes = await req('/api/plugins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        manifest: {
          id: 'user.e2e.patch',
          name: 'E2E Patch',
          version: '1.0.0',
          author: 'E2E',
          description: 'Test plugin',
        },
      }),
    });
    expect(savePluginRes.status).toBe(201);
    const listPluginsRes = await req('/api/plugins');
    expect(listPluginsRes.status).toBe(200);
    expect(listPluginsRes.data.plugins.some((p: { id: string }) => p.id === 'user.e2e.patch')).toBe(
      true
    );
  });
});
