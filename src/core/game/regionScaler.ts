import type {
  LatLng,
  ScaledRegionParameters,
  ScaleTier,
  SessionRegion,
  SessionSettings,
} from '../types/game';
import type { RegionPreset } from '../plugins/schema';

export function determineScaleTier(radiusKm: number): ScaleTier {
  if (radiusKm <= 15) return 'small';
  if (radiusKm <= 75) return 'medium';
  return 'large';
}

export function scaleRegionParameters(radiusKm: number): ScaledRegionParameters {
  const clamped = Math.max(2, Math.min(1200, radiusKm));
  const scaleTier = determineScaleTier(clamped);

  if (scaleTier === 'small') {
    const hidingTimeMinutes = Math.max(20, Math.round(clamped * 2.5));
    return {
      scaleTier,
      hidingTimeMinutes,
      endgameRadiusMeters: Math.max(200, Math.round(clamped * 25)),
      radarRadiiKm: [0.5, 1, 2, 5, Math.max(8, Math.round(clamped * 0.6))],
      thermometerDistancesKm: [0.5, 1, 3, 5],
      tentaclesRadiusKm: Math.max(1, Math.round(clamped * 0.3 * 10) / 10),
      tentaclesMaxTargets: 4,
      recommendedMaxDeckPower: 35,
    };
  }

  if (scaleTier === 'medium') {
    const hidingTimeMinutes = Math.max(45, Math.min(150, Math.round(30 + clamped * 1.2)));
    return {
      scaleTier,
      hidingTimeMinutes,
      endgameRadiusMeters: Math.max(400, Math.min(1200, Math.round(clamped * 12))),
      radarRadiiKm: [1, 3, 5, 10, 20, Math.round(clamped * 0.5)],
      thermometerDistancesKm: [1, 3, 8, 15, 25],
      tentaclesRadiusKm: Math.max(2, Math.round(clamped * 0.25)),
      tentaclesMaxTargets: 5,
      recommendedMaxDeckPower: 45,
    };
  }

  const hidingTimeMinutes = Math.max(120, Math.min(300, Math.round(90 + clamped * 0.4)));
  return {
    scaleTier,
    hidingTimeMinutes,
    endgameRadiusMeters: Math.max(800, Math.min(2500, Math.round(clamped * 4))),
    radarRadiiKm: [5, 15, 30, 50, 100, Math.round(clamped * 0.45)],
    thermometerDistancesKm: [5, 15, 40, 80, 150],
    tentaclesRadiusKm: Math.max(10, Math.round(clamped * 0.15)),
    tentaclesMaxTargets: 6,
    recommendedMaxDeckPower: 60,
  };
}

export function computeBoundsFromCenter(center: LatLng, radiusKm: number) {
  const latDelta = radiusKm / 111.32;
  const lngDelta = radiusKm / (111.32 * Math.max(0.2, Math.cos((center.lat * Math.PI) / 180)));
  return {
    south: Number((center.lat - latDelta).toFixed(5)),
    west: Number((center.lng - lngDelta).toFixed(5)),
    north: Number((center.lat + latDelta).toFixed(5)),
    east: Number((center.lng + lngDelta).toFixed(5)),
  };
}

export function buildRegionFromPreset(preset: RegionPreset): SessionRegion {
  const scaled = scaleRegionParameters(preset.radiusKm);
  return {
    presetId: preset.id,
    name: preset.name,
    center: preset.center,
    radiusKm: preset.radiusKm,
    bounds: computeBoundsFromCenter(preset.center, preset.radiusKm),
    suggestedStart: {
      name: preset.suggestedStartName,
      position: preset.suggestedStartPosition,
      reason: preset.suggestedStartReason,
    },
    scaleTier: scaled.scaleTier,
  };
}

export function buildCustomRegion(
  name: string,
  center: LatLng,
  radiusKm: number,
  suggestedStart?: { name: string; position: LatLng; reason: string }
): SessionRegion {
  const scaled = scaleRegionParameters(radiusKm);
  return {
    name: name.trim() || 'Eigene Region',
    center,
    radiusKm,
    bounds: computeBoundsFromCenter(center, radiusKm),
    suggestedStart: suggestedStart ?? {
      name: `Zentraler Startpunkt (${name.trim() || 'Region'})`,
      position: center,
      reason: 'Automatisch am Regionszentrum vorgeschlagen (empfohlen: nächster Fern-/Regionalbahnhof).',
    },
    scaleTier: scaled.scaleTier,
  };
}

export function applyRegionScalingToSettings(
  settings: SessionSettings,
  radiusKm: number,
  rulesetHidingMultiplier = 1,
  rulesetEndgameMultiplier = 1
): SessionSettings {
  const scaled = scaleRegionParameters(radiusKm);
  return {
    ...settings,
    hidingTimeMinutes: Math.max(10, Math.round(scaled.hidingTimeMinutes * rulesetHidingMultiplier)),
    endgameRadiusMeters: Math.max(150, Math.round(scaled.endgameRadiusMeters * rulesetEndgameMultiplier)),
    draftMode: {
      ...settings.draftMode,
      maxDeckPower: scaled.recommendedMaxDeckPower,
    },
  };
}
