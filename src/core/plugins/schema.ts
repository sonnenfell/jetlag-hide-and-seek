import { z } from 'zod';

export const LatLngSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const TransitModeSchema = z.enum([
  'rail',
  'regional',
  'sbahn',
  'ubahn',
  'tram',
  'bus',
  'ferry',
]);

export const QuestionCategorySchema = z.enum([
  'radar',
  'thermometer',
  'tentacles',
  'matching',
  'measuring',
  'photo',
  'custom',
]);

export const CardDefinitionSchema = z.object({
  id: z.string().min(2).max(80),
  name: z.string().min(2).max(100),
  kind: z.enum(['time_bonus', 'powerup', 'curse', 'custom']),
  description: z.string().min(2).max(400),
  powerCost: z.number().int().min(1).max(20),
  copies: z.number().int().min(1).max(12).default(1),
  minutesBonus: z.number().int().min(0).max(180).optional(),
  effectKey: z
    .enum([
      'veto',
      'randomize',
      'duplicate',
      'move',
      'discard_draw',
      'hand_plus_one',
      'curse',
      'time_bonus',
      'custom',
    ])
    .optional(),
  curseMinutes: z.number().int().min(1).max(240).optional(),
});

export const QuestionTemplateSchema = z.object({
  id: z.string().min(2).max(80),
  category: QuestionCategorySchema,
  title: z.string().min(2).max(120),
  promptTemplate: z.string().min(2).max(300),
  description: z.string().min(2).max(400),
  costDraw: z.number().int().min(0).max(10),
  costKeep: z.number().int().min(0).max(10),
  requiresPhoto: z.boolean().default(false),
  autoOverlayType: z
    .enum(['radar', 'thermometer', 'voronoi', 'clue_pin', 'none'])
    .default('none'),
  distanceKmOptions: z.array(z.number().positive()).optional(),
});

export const RulesetDefinitionSchema = z.object({
  id: z.string().min(2).max(80),
  name: z.string().min(2).max(100),
  tagline: z.string().min(2).max(200),
  description: z.string().min(2).max(500),
  hidingTimeMultiplier: z.number().min(0.25).max(3).default(1),
  endgameRadiusMultiplier: z.number().min(0.25).max(3).default(1),
  handLimit: z.number().int().min(3).max(12).default(6),
  defaultMaxDeckPower: z.number().int().min(10).max(200).default(45),
  allowedTransitModes: z
    .array(TransitModeSchema)
    .default(['rail', 'regional', 'sbahn', 'ubahn', 'tram', 'bus', 'ferry']),
  allowPhotoQuestions: z.boolean().default(true),
  cardIds: z.array(z.string()).default([]),
  questionIds: z.array(z.string()).default([]),
});

export const PatchModificationSchema = z.object({
  hidingTimeMultiplier: z.number().min(0.25).max(3).optional(),
  endgameRadiusMultiplier: z.number().min(0.25).max(3).optional(),
  handLimitDelta: z.number().int().min(-3).max(6).optional(),
  vetoLocksCategory: z.boolean().optional(),
  vetoCooldownMinutes: z.number().int().min(0).max(120).optional(),
  vetoBonusDraw: z.number().int().min(0).max(5).optional(),
  curseDurationMultiplier: z.number().min(0.5).max(3).optional(),
  timeBonusMultiplier: z.number().min(0.5).max(3).optional(),
  allowedTransitModesOverride: z.array(TransitModeSchema).optional(),
  forceOverlayMode: z.enum(['auto', 'manual']).optional(),
  disablePhotoQuestions: z.boolean().optional(),
});

export const PatchDefinitionSchema = z.object({
  id: z.string().min(2).max(80),
  name: z.string().min(2).max(100),
  description: z.string().min(2).max(400),
  targetRulesetIds: z.array(z.string()).optional(),
  modifications: PatchModificationSchema,
});

export const MapLayerDefinitionSchema = z.object({
  id: z.string().min(2).max(80),
  name: z.string().min(2).max(100),
  description: z.string().max(300).optional(),
  provider: z.enum(['osm_tile', 'overlay_tile']),
  tileUrl: z.string().url().max(500),
  attribution: z.string().min(2).max(200),
  maxZoom: z.number().int().min(1).max(22).default(19),
  opacity: z.number().min(0.1).max(1).default(1),
});

export const RegionPresetSchema = z.object({
  id: z.string().min(2).max(80),
  name: z.string().min(2).max(100),
  country: z.string().min(2).max(80),
  description: z.string().max(300).optional(),
  center: LatLngSchema,
  radiusKm: z.number().min(2).max(1200),
  suggestedStartName: z.string().min(2).max(120),
  suggestedStartPosition: LatLngSchema,
  suggestedStartReason: z.string().min(2).max(240),
});

export const PluginManifestSchema = z.object({
  id: z.string().regex(/^[a-z0-9._-]{3,80}$/, 'Plugin-ID darf nur Kleinbuchstaben, Zahlen, ".", "_" und "-" enthalten.'),
  name: z.string().min(2).max(100),
  version: z.string().min(1).max(24),
  author: z.string().min(1).max(80),
  description: z.string().min(2).max(500),
  isBuiltin: z.boolean().default(false),
  tags: z.array(z.string().max(32)).max(12).default([]),
  rulesets: z.array(RulesetDefinitionSchema).default([]),
  patches: z.array(PatchDefinitionSchema).default([]),
  cards: z.array(CardDefinitionSchema).default([]),
  questionTypes: z.array(QuestionTemplateSchema).default([]),
  mapLayers: z.array(MapLayerDefinitionSchema).default([]),
  regions: z.array(RegionPresetSchema).default([]),
});

export type CardDefinition = z.infer<typeof CardDefinitionSchema>;
export type QuestionTemplate = z.infer<typeof QuestionTemplateSchema>;
export type RulesetDefinition = z.infer<typeof RulesetDefinitionSchema>;
export type PatchDefinition = z.infer<typeof PatchDefinitionSchema>;
export type MapLayerDefinition = z.infer<typeof MapLayerDefinitionSchema>;
export type RegionPreset = z.infer<typeof RegionPresetSchema>;
export type PluginManifest = z.infer<typeof PluginManifestSchema>;

export interface StoredPluginRecord {
  id: string;
  ownerId: string;
  authorName: string;
  isPublic: boolean;
  manifest: PluginManifest;
  createdAt: number;
  updatedAt: number;
}
