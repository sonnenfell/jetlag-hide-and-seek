import { describe, expect, it } from 'vitest';
import { createDefaultPluginKernel } from '../plugins/builtins';
import { validatePluginManifestJson } from '../plugins/kernel';

describe('PluginKernel & Builtins', () => {
  it('registers Classic, Expert, Standard Patches, and Regions identically via manifest schema', () => {
    const kernel = createDefaultPluginKernel();
    const rulesets = kernel.listRulesets();
    const patches = kernel.listPatches();
    const regions = kernel.listRegions();

    expect(rulesets.map((r) => r.id)).toEqual(expect.arrayContaining(['classic', 'expert']));
    expect(patches.map((p) => p.id)).toContain('patch.stronger_veto');
    expect(regions.length).toBeGreaterThanOrEqual(7);
  });

  it('applies patches like Stronger Vetos and Rail Only on top of Classic ruleset', () => {
    const kernel = createDefaultPluginKernel();
    const config = kernel.resolveGameConfiguration({
      rulesetId: 'classic',
      activePatchIds: ['patch.stronger_veto', 'patch.rail_only', 'patch.no_photo_questions'],
      regionRadiusKm: 22,
    });

    expect(config.recommendedSettings.vetoLocksCategory).toBe(true);
    expect(config.recommendedSettings.vetoCooldownMinutes).toBe(15);
    expect(config.recommendedSettings.vetoBonusDraw).toBe(1);
    expect(config.recommendedSettings.allowedTransitModes).not.toContain('bus');
    expect(config.recommendedSettings.allowPhotoQuestions).toBe(false);
    expect(config.questionTypes.some((q) => q.requiresPhoto)).toBe(false);
  });

  it('validates custom user extension manifests with Zod and integrates them into rulesets', () => {
    const customJson = JSON.stringify({
      id: 'user.nachtmodus',
      name: 'Nachtjagd Extension',
      version: '0.1.0',
      author: 'Community',
      description: 'Fügt ein Nacht-Patch und eine benutzerdefinierte Frage hinzu.',
      patches: [
        {
          id: 'patch.night_bonus',
          name: 'Nachtbonus (+50% Zeitbonus)',
          description: 'Verstärkt alle Zeitbonus-Karten.',
          modifications: { timeBonusMultiplier: 1.5 },
        },
      ],
      questionTypes: [
        {
          id: 'q.user.streetlamp',
          category: 'custom',
          title: 'Straßenlaternen-Check',
          promptTemplate: 'Wie viele Laternen siehst du im Umkreis von 20m?',
          description: 'Zähle sichtbare Laternen.',
          costDraw: 2,
          costKeep: 1,
        },
      ],
    });

    const validation = validatePluginManifestJson(customJson);
    expect(validation.valid).toBe(true);

    const kernel = createDefaultPluginKernel();
    kernel.register(validation.manifest!);
    const resolved = kernel.resolveGameConfiguration({
      rulesetId: 'classic',
      activePatchIds: ['patch.night_bonus'],
      regionRadiusKm: 20,
    });

    expect(resolved.recommendedSettings.timeBonusMultiplier).toBe(1.5);
    expect(resolved.questionTypes.some((q) => q.id === 'q.user.streetlamp')).toBe(true);
  });
});
