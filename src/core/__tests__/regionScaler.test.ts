import { describe, expect, it } from 'vitest';
import {
  buildRegionFromPreset,
  determineScaleTier,
  scaleRegionParameters,
} from '../game/regionScaler';
import { baseRegionsLayersPlugin } from '../plugins/builtins/baseRegionsLayersPlugin';

describe('regionScaler', () => {
  it('classifies city, regional, and country tiers accurately', () => {
    expect(determineScaleTier(8)).toBe('small');
    expect(determineScaleTier(15)).toBe('small');
    expect(determineScaleTier(35)).toBe('medium');
    expect(determineScaleTier(75)).toBe('medium');
    expect(determineScaleTier(250)).toBe('large');
  });

  it('scales hiding time, endgame radius, and radar distances monotonically with region size', () => {
    const city = scaleRegionParameters(10);
    const region = scaleRegionParameters(50);
    const country = scaleRegionParameters(350);

    expect(city.hidingTimeMinutes).toBeLessThan(region.hidingTimeMinutes);
    expect(region.hidingTimeMinutes).toBeLessThan(country.hidingTimeMinutes);
    expect(city.endgameRadiusMeters).toBeLessThan(country.endgameRadiusMeters);
    expect(city.radarRadiiKm[0]).toBeLessThan(country.radarRadiiKm[0]);
  });

  it('builds a session region with bounds and suggested start point from a preset', () => {
    const berlin = baseRegionsLayersPlugin.regions.find((r) => r.id === 'berlin');
    expect(berlin).toBeDefined();
    const built = buildRegionFromPreset(berlin!);

    expect(built.name).toContain('Berlin');
    expect(built.suggestedStart.name).toBe('Berlin Hauptbahnhof');
    expect(built.bounds.north).toBeGreaterThan(built.bounds.south);
    expect(built.bounds.east).toBeGreaterThan(built.bounds.west);
    expect(built.scaleTier).toBe('medium');
  });
});
