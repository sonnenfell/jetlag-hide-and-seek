import { describe, expect, it } from 'vitest';
import { computeMaxReachabilityFromData } from '../transit/reachabilityEngine.js';

describe('transit reachabilityEngine', () => {
  const origin = { lat: 52.52508, lng: 13.3694 };
  const sampleStops = [
    {
      id: 'stop-rail',
      name: 'Berlin Hauptbahnhof',
      position: { lat: 52.5252, lng: 13.3698 },
      products: ['rail', 'regional', 'sbahn', 'ubahn'],
      source: 'test',
    },
    {
      id: 'stop-bus',
      name: 'Bushaltestelle Nord',
      position: { lat: 52.532, lng: 13.38 },
      products: ['bus'],
      source: 'test',
    },
  ];

  it('computes a valid GeoJSON isochrone polygon and reachable stops', () => {
    const res = computeMaxReachabilityFromData({
      origin,
      durationMinutes: 45,
      allowedModes: ['rail', 'regional', 'sbahn', 'ubahn', 'bus'],
      stops: sampleStops,
    });

    expect(res.areaKm2).toBeGreaterThan(100);
    expect(res.reachableStops.length).toBe(2);
    expect(res.isochroneGeoJson.geometry.type).toMatch(/Polygon|MultiPolygon/);
  });

  it('excludes bus-only stops when rail_only modes are enforced', () => {
    const railOnly = computeMaxReachabilityFromData({
      origin,
      durationMinutes: 45,
      allowedModes: ['rail', 'regional', 'sbahn', 'ubahn'],
      stops: sampleStops,
    });

    expect(railOnly.reachableStops.map((s: { id: string }) => s.id)).not.toContain('stop-bus');
    expect(railOnly.reachableStops.map((s: { id: string }) => s.id)).toContain('stop-rail');

    const busOnly = computeMaxReachabilityFromData({
      origin,
      durationMinutes: 45,
      allowedModes: ['bus'],
      stops: sampleStops,
    });
    expect(busOnly.areaKm2).toBeLessThan(railOnly.areaKm2);
  });
});
