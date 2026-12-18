import { describe, expect, it } from 'vitest';
import { TurfGeometryAdapter } from '../adapters/geometry/TurfGeometryAdapter';
import {
  buildRadarOverlayFeature,
  buildTentaclesOverlayCollection,
  buildThermometerOverlayFeature,
  computePlayfieldMetrics,
} from '../game/overlayEngine';
import { buildRegionFromPreset } from '../game/regionScaler';
import { baseRegionsLayersPlugin } from '../plugins/builtins/baseRegionsLayersPlugin';

describe('overlayEngine & TurfGeometryAdapter', () => {
  const geometry = new TurfGeometryAdapter();
  const berlinPreset = baseRegionsLayersPlugin.regions.find((r) => r.id === 'berlin')!;
  const region = buildRegionFromPreset(berlinPreset);

  it('excludes a radar miss circle and reduces remaining playfield area', () => {
    const radar = buildRadarOverlayFeature(geometry, region.center, 5, region, false);
    const metrics = computePlayfieldMetrics(geometry, region, [
      {
        id: 'ov1',
        sessionId: 's1',
        ownerId: 'p1',
        type: radar.type,
        label: radar.label,
        source: 'auto',
        geoJsonString: JSON.stringify(radar.feature),
        style: { color: '#e63946', hatch: true, opacity: 0.35 },
        visible: true,
        createdAt: Date.now(),
      },
    ]);

    expect(metrics.totalRegionKm2).toBeGreaterThan(1400);
    expect(metrics.eliminatedAreaKm2).toBeGreaterThan(70);
    expect(metrics.remainingAreaKm2).toBeLessThan(metrics.totalRegionKm2);
    expect(metrics.eliminatedPercent).toBeGreaterThan(4);
  });

  it('keeps only the circle when radar hits (excludes outside region)', () => {
    const radar = buildRadarOverlayFeature(geometry, region.center, 5, region, true);
    const metrics = computePlayfieldMetrics(geometry, region, [
      {
        id: 'ov2',
        sessionId: 's1',
        ownerId: 'p1',
        type: radar.type,
        label: radar.label,
        source: 'auto',
        geoJsonString: JSON.stringify(radar.feature),
        style: { color: '#1d6fa5', hatch: true, opacity: 0.35 },
        visible: true,
        createdAt: Date.now(),
      },
    ]);

    expect(metrics.remainingAreaKm2).toBeGreaterThan(70);
    expect(metrics.remainingAreaKm2).toBeLessThan(85);
    expect(metrics.eliminatedPercent).toBeGreaterThan(90);
  });

  it('splits the search area roughly in half with a perpendicular bisector thermometer', () => {
    const p1 = { lat: 52.52, lng: 13.35 };
    const p2 = { lat: 52.52, lng: 13.45 };
    const thermo = buildThermometerOverlayFeature(geometry, p1, p2, 'warmer', region);
    const metrics = computePlayfieldMetrics(geometry, region, [
      {
        id: 'ov3',
        sessionId: 's1',
        ownerId: 'p1',
        type: 'thermometer',
        label: thermo.label,
        source: 'auto',
        geoJsonString: JSON.stringify(thermo.feature),
        style: { color: '#d97706', hatch: true, opacity: 0.35 },
        visible: true,
        createdAt: Date.now(),
      },
    ]);

    expect(metrics.eliminatedPercent).toBeGreaterThan(40);
    expect(metrics.eliminatedPercent).toBeLessThan(60);
  });

  it('creates Voronoi exclusion zones for Tentacles questions', () => {
    const targets = [
      { lat: 52.525, lng: 13.369 },
      { lat: 52.521, lng: 13.413 },
      { lat: 52.507, lng: 13.332 },
    ];
    const tentacles = buildTentaclesOverlayCollection(geometry, targets, 0, region, 6);
    expect(tentacles.allCells.features).toHaveLength(3);
    expect(geometry.areaKm2(tentacles.feature)).toBeGreaterThan(20);
  });
});
