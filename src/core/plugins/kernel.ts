import {
  PluginManifestSchema,
  type CardDefinition,
  type MapLayerDefinition,
  type PatchDefinition,
  type PluginManifest,
  type QuestionTemplate,
  type RegionPreset,
  type RulesetDefinition,
} from './schema';
import type { SessionSettings, TransitMode } from '../types/game';
import { scaleRegionParameters } from '../game/regionScaler';

export interface ResolvedGameConfiguration {
  ruleset: RulesetDefinition;
  appliedPatches: PatchDefinition[];
  cards: CardDefinition[];
  questionTypes: QuestionTemplate[];
  mapLayers: MapLayerDefinition[];
  regions: RegionPreset[];
  recommendedSettings: SessionSettings;
}

export class PluginKernel {
  private manifests = new Map<string, PluginManifest>();

  register(rawManifest: unknown): PluginManifest {
    const manifest = PluginManifestSchema.parse(rawManifest);
    this.manifests.set(manifest.id, manifest);
    return manifest;
  }

  registerMany(rawManifests: unknown[]): PluginManifest[] {
    return rawManifests.map((m) => this.register(m));
  }

  unregister(pluginId: string): boolean {
    return this.manifests.delete(pluginId);
  }

  getManifest(pluginId: string): PluginManifest | undefined {
    return this.manifests.get(pluginId);
  }

  listManifests(): PluginManifest[] {
    return Array.from(this.manifests.values());
  }

  private getActiveManifests(activePluginIds?: string[]): PluginManifest[] {
    const all = this.listManifests();
    if (!activePluginIds) return all;
    const activeSet = new Set(activePluginIds);
    return all.filter((m) => m.isBuiltin || activeSet.has(m.id));
  }

  listRulesets(activePluginIds?: string[]): RulesetDefinition[] {
    return this.getActiveManifests(activePluginIds).flatMap((m) => m.rulesets);
  }

  listPatches(activePluginIds?: string[]): PatchDefinition[] {
    return this.getActiveManifests(activePluginIds).flatMap((m) => m.patches);
  }

  listCards(activePluginIds?: string[]): CardDefinition[] {
    const byId = new Map<string, CardDefinition>();
    for (const m of this.getActiveManifests(activePluginIds)) {
      for (const card of m.cards) {
        byId.set(card.id, card);
      }
    }
    return Array.from(byId.values());
  }

  listQuestionTypes(activePluginIds?: string[]): QuestionTemplate[] {
    const byId = new Map<string, QuestionTemplate>();
    for (const m of this.getActiveManifests(activePluginIds)) {
      for (const qt of m.questionTypes) {
        byId.set(qt.id, qt);
      }
    }
    return Array.from(byId.values());
  }

  listMapLayers(activePluginIds?: string[]): MapLayerDefinition[] {
    const byId = new Map<string, MapLayerDefinition>();
    for (const m of this.getActiveManifests(activePluginIds)) {
      for (const layer of m.mapLayers) {
        byId.set(layer.id, layer);
      }
    }
    return Array.from(byId.values());
  }

  listRegions(activePluginIds?: string[]): RegionPreset[] {
    const byId = new Map<string, RegionPreset>();
    for (const m of this.getActiveManifests(activePluginIds)) {
      for (const reg of m.regions) {
        byId.set(reg.id, reg);
      }
    }
    return Array.from(byId.values());
  }

  resolveGameConfiguration(params: {
    rulesetId: string;
    activePatchIds: string[];
    activePluginIds?: string[];
    regionRadiusKm: number;
    baseSettings?: Partial<SessionSettings>;
  }): ResolvedGameConfiguration {
    const rulesets = this.listRulesets(params.activePluginIds);
    const ruleset =
      rulesets.find((r) => r.id === params.rulesetId) ??
      rulesets[0] ?? {
        id: 'fallback',
        name: 'Standard',
        tagline: 'Basis-Regelset',
        description: 'Fallback-Regelset',
        hidingTimeMultiplier: 1,
        endgameRadiusMultiplier: 1,
        handLimit: 6,
        defaultMaxDeckPower: 45,
        allowedTransitModes: ['rail', 'regional', 'sbahn', 'ubahn', 'tram', 'bus', 'ferry'] as TransitMode[],
        allowPhotoQuestions: true,
        cardIds: [],
        questionIds: [],
      };

    const allPatches = this.listPatches(params.activePluginIds);
    const patchSet = new Set(params.activePatchIds);
    const appliedPatches = allPatches.filter(
      (p) =>
        patchSet.has(p.id) &&
        (!p.targetRulesetIds || p.targetRulesetIds.length === 0 || p.targetRulesetIds.includes(ruleset.id))
    );

    const allCards = this.listCards(params.activePluginIds);
    const cards =
      ruleset.cardIds.length > 0
        ? allCards.filter((c) => ruleset.cardIds.includes(c.id) || !c.id.startsWith('classic.') && !c.id.startsWith('expert.'))
        : allCards;

    let allowPhotoQuestions = ruleset.allowPhotoQuestions;
    let hidingMultiplier = ruleset.hidingTimeMultiplier;
    let endgameMultiplier = ruleset.endgameRadiusMultiplier;
    let handLimit = ruleset.handLimit;
    let vetoLocksCategory = false;
    let vetoCooldownMinutes = 0;
    let vetoBonusDraw = 0;
    let curseDurationMultiplier = 1;
    let timeBonusMultiplier = 1;
    let allowedTransitModes = [...ruleset.allowedTransitModes];
    let overlayMode = params.baseSettings?.overlayMode ?? 'auto';

    for (const patch of appliedPatches) {
      const mod = patch.modifications;
      if (mod.hidingTimeMultiplier !== undefined) hidingMultiplier *= mod.hidingTimeMultiplier;
      if (mod.endgameRadiusMultiplier !== undefined) endgameMultiplier *= mod.endgameRadiusMultiplier;
      if (mod.handLimitDelta !== undefined) handLimit = Math.max(3, Math.min(12, handLimit + mod.handLimitDelta));
      if (mod.vetoLocksCategory !== undefined) vetoLocksCategory = vetoLocksCategory || mod.vetoLocksCategory;
      if (mod.vetoCooldownMinutes !== undefined) vetoCooldownMinutes = Math.max(vetoCooldownMinutes, mod.vetoCooldownMinutes);
      if (mod.vetoBonusDraw !== undefined) vetoBonusDraw = Math.max(vetoBonusDraw, mod.vetoBonusDraw);
      if (mod.curseDurationMultiplier !== undefined) curseDurationMultiplier *= mod.curseDurationMultiplier;
      if (mod.timeBonusMultiplier !== undefined) timeBonusMultiplier *= mod.timeBonusMultiplier;
      if (mod.allowedTransitModesOverride) allowedTransitModes = [...mod.allowedTransitModesOverride];
      if (mod.forceOverlayMode) overlayMode = mod.forceOverlayMode;
      if (mod.disablePhotoQuestions) allowPhotoQuestions = false;
    }

    const allQuestions = this.listQuestionTypes(params.activePluginIds);
    const questionTypes = allQuestions.filter((qt) => {
      if (!allowPhotoQuestions && (qt.requiresPhoto || qt.category === 'photo')) return false;
      if (ruleset.questionIds.length === 0) return true;
      return ruleset.questionIds.includes(qt.id) || (!qt.id.startsWith('q.classic.') && !qt.id.startsWith('q.expert.'));
    });

    const scaled = scaleRegionParameters(params.regionRadiusKm);

    const recommendedSettings: SessionSettings = {
      hidingTimeMinutes: Math.max(10, Math.round(scaled.hidingTimeMinutes * hidingMultiplier)),
      endgameRadiusMeters: Math.max(150, Math.round(scaled.endgameRadiusMeters * endgameMultiplier)),
      overlayMode,
      allowTransitReachability: params.baseSettings?.allowTransitReachability ?? true,
      allowedTransitModes,
      draftMode: {
        enabled: params.baseSettings?.draftMode?.enabled ?? false,
        maxDeckPower: params.baseSettings?.draftMode?.maxDeckPower ?? Math.max(ruleset.defaultMaxDeckPower, scaled.recommendedMaxDeckPower),
        minCards: params.baseSettings?.draftMode?.minCards ?? 10,
        maxCards: params.baseSettings?.draftMode?.maxCards ?? 24,
      },
      handLimit,
      vetoCooldownMinutes,
      vetoLocksCategory,
      vetoBonusDraw,
      curseDurationMultiplier,
      timeBonusMultiplier,
      allowPhotoQuestions,
    };

    return {
      ruleset,
      appliedPatches,
      cards,
      questionTypes,
      mapLayers: this.listMapLayers(params.activePluginIds),
      regions: this.listRegions(params.activePluginIds),
      recommendedSettings,
    };
  }
}

export function validatePluginManifestJson(jsonText: string): {
  valid: boolean;
  manifest?: PluginManifest;
  errors: string[];
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return {
      valid: false,
      errors: [`Ungültiges JSON: ${err instanceof Error ? err.message : String(err)}`],
    };
  }
  const result = PluginManifestSchema.safeParse(parsed);
  if (!result.success) {
    return {
      valid: false,
      errors: result.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`),
    };
  }
  return { valid: true, manifest: result.data, errors: [] };
}
