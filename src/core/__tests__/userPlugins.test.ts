import { describe, expect, it } from 'vitest';
import { createDefaultPluginKernel } from '../plugins/builtins';
import { validatePluginManifestJson } from '../plugins/kernel';

describe('User Plugins & Extensions lifecycle', () => {
  it('registers custom rulesets, patches, cards, questionTypes, mapLayers, and regions through the same kernel', () => {
    const kernel = createDefaultPluginKernel();
    const manifestJson = JSON.stringify({
      id: 'user.complete.extension',
      name: 'Komplett-Erweiterung Alpen',
      version: '2.1.0',
      author: 'Community Builder',
      description: 'Testet alle Erweiterungstypen gleichzeitig.',
      rulesets: [
        {
          id: 'alpen_express',
          name: 'Alpen Express',
          tagline: 'Bergbahnen & Fernzüge',
          description: 'Spezielles Regelset für die Alpen.',
          hidingTimeMultiplier: 1.2,
          endgameRadiusMultiplier: 1.0,
          handLimit: 7,
          defaultMaxDeckPower: 50,
          allowedTransitModes: ['rail', 'regional', 'bus'],
          allowPhotoQuestions: true,
        },
      ],
      patches: [
        {
          id: 'patch.alpen_veto',
          name: 'Alpen-Veto',
          description: 'Sperrt Kategorien 20 Min.',
          modifications: { vetoLocksCategory: true, vetoCooldownMinutes: 20, vetoBonusDraw: 2 },
        },
      ],
      cards: [
        {
          id: 'user.alpen_bonus',
          name: '+25 Min. Gipfelbonus',
          kind: 'time_bonus',
          description: 'Großer Zeitbonus.',
          powerCost: 9,
          copies: 2,
          minutesBonus: 25,
          effectKey: 'time_bonus',
        },
      ],
      questionTypes: [
        {
          id: 'q.user.elevation',
          category: 'custom',
          title: 'Höhenmeter-Check',
          promptTemplate: 'Liegt dein Bahnhof über 800m ü.NN?',
          description: 'Alpen-Spezialfrage.',
          costDraw: 2,
          costKeep: 1,
        },
      ],
      mapLayers: [
        {
          id: 'user_osm_hot',
          name: 'OSM Humanitarian',
          provider: 'osm_tile',
          tileUrl: 'https://a.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png',
          attribution: '© HOT & OpenStreetMap',
        },
      ],
      regions: [
        {
          id: 'innsbruck',
          name: 'Innsbruck & Inntal',
          country: 'Österreich',
          center: { lat: 47.269, lng: 11.404 },
          radiusKm: 28,
          suggestedStartName: 'Innsbruck Hauptbahnhof',
          suggestedStartPosition: { lat: 47.263, lng: 11.401 },
          suggestedStartReason: 'Knotenpunkt für Brenner-, Arlberg- und Inntalstrecke.',
        },
      ],
    });

    const parsed = validatePluginManifestJson(manifestJson);
    expect(parsed.valid).toBe(true);
    kernel.register(parsed.manifest!);

    const resolved = kernel.resolveGameConfiguration({
      rulesetId: 'alpen_express',
      activePatchIds: ['patch.alpen_veto'],
      regionRadiusKm: 28,
    });

    expect(resolved.ruleset.name).toBe('Alpen Express');
    expect(resolved.recommendedSettings.vetoCooldownMinutes).toBe(20);
    expect(resolved.recommendedSettings.vetoBonusDraw).toBe(2);
    expect(resolved.cards.some((c) => c.id === 'user.alpen_bonus')).toBe(true);
    expect(resolved.questionTypes.some((q) => q.id === 'q.user.elevation')).toBe(true);
    expect(resolved.mapLayers.some((l) => l.id === 'user_osm_hot')).toBe(true);
    expect(resolved.regions.some((r) => r.id === 'innsbruck')).toBe(true);
  });

  it('rejects invalid plugin manifests with clear Zod errors', () => {
    const invalid = validatePluginManifestJson('{ "id": "INVALID ID!", "name": "x" }');
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.length).toBeGreaterThan(0);
  });
});
