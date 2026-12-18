import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon } from 'geojson';
import type { IGeometryAdapter } from '../adapters/types';
import type { LatLng, MapOverlayItem, SessionRegion } from '../types/game';

export interface PlayfieldAreaMetrics {
  totalRegionKm2: number;
  remainingAreaKm2: number;
  eliminatedAreaKm2: number;
  eliminatedPercent: number;
  remainingGeoJson: Feature<Polygon | MultiPolygon> | null;
}

export function buildRadarOverlayFeature(
  geometry: IGeometryAdapter,
  center: LatLng,
  radiusKm: number,
  region: SessionRegion,
  insideHit: boolean
): { type: 'radar_include' | 'radar_exclude'; feature: Feature<Polygon | MultiPolygon>; label: string } {
  const circle = geometry.createCircle(center, radiusKm, 64);
  if (insideHit) {
    // Verstecker ist INNERHALB -> Alles AUSSERHALB des Kreises innerhalb der Region ausschließen
    const regionPoly = geometry.createCircle(region.center, region.radiusKm, 72);
    const outsideExcluded = geometry.subtractPolygon(regionPoly, circle) ?? circle;
    return {
      type: 'radar_include',
      feature: outsideExcluded,
      label: `Radar ${radiusKm} km: JA (Außenbereich ausgeschlossen)`,
    };
  }
  return {
    type: 'radar_exclude',
    feature: circle,
    label: `Radar ${radiusKm} km: NEIN (ausgeschlossen)`,
  };
}

export function buildThermometerOverlayFeature(
  geometry: IGeometryAdapter,
  startPoint: LatLng,
  endPoint: LatLng,
  answer: 'warmer' | 'colder',
  region: SessionRegion
): { feature: Feature<Polygon | MultiPolygon>; label: string } {
  // Sucher sind bei "warmer" näher bei endPoint -> der Verstecker kann NICHT auf der startPoint-Seite sein (startPoint-Halbebene ausschließen).
  // Bei "colder" sind Sucher weiter weg bei endPoint -> der Verstecker ist auf der startPoint-Seite (endPoint-Halbebene ausschließen).
  const excludeSide = answer === 'warmer' ? 'A' : 'B';
  const regionPoly = geometry.createCircle(region.center, region.radiusKm, 72);
  const halfPlaneExclude = geometry.createPerpendicularBisectorHalfPlane(
    startPoint,
    endPoint,
    excludeSide,
    region.bounds
  );
  const clipped = geometry.intersectPolygons(regionPoly, halfPlaneExclude) ?? halfPlaneExclude;
  return {
    feature: clipped,
    label: `Thermometer: ${answer === 'warmer' ? 'Wärmer (Startseite ausgeschlossen)' : 'Kälter (Zielseite ausgeschlossen)'}`,
  };
}

export function buildTentaclesOverlayCollection(
  geometry: IGeometryAdapter,
  targets: LatLng[],
  selectedIndex: number,
  region: SessionRegion,
  radiusKm: number
): { feature: Feature<Polygon | MultiPolygon>; allCells: FeatureCollection<Polygon>; label: string } {
  const cells = geometry.createVoronoiCells(targets, region.bounds);
  const regionCircle = geometry.createCircle(targets[0] ?? region.center, radiusKm, 64);
  const targetCell = cells.features[selectedIndex];

  if (!targetCell) {
    return {
      feature: regionCircle,
      allCells: cells,
      label: `Tentacles (${targets.length} Ziele)`,
    };
  }

  // Alles innerhalb des Tentacles-Radius AUSSER der gewählten Zelle wird ausgeschlossen
  const allowedZone = geometry.intersectPolygons(regionCircle, targetCell) ?? targetCell;
  const excluded = geometry.subtractPolygon(regionCircle, allowedZone) ?? regionCircle;
  return {
    feature: excluded,
    allCells: cells,
    label: `Tentacles (${radiusKm} km): Ziel #${selectedIndex + 1} aktiv`,
  };
}

export function buildPinOverlayFeature(point: LatLng, label: string): Feature<Point> {
  return {
    type: 'Feature',
    properties: { label },
    geometry: {
      type: 'Point',
      coordinates: [point.lng, point.lat],
    },
  };
}

export function buildPolygonOverlayFeature(points: LatLng[]): Feature<Polygon> {
  const ring = points.map((p) => [p.lng, p.lat]);
  if (ring.length > 0) {
    ring.push(ring[0]);
  }
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [ring],
    },
  };
}

export function computePlayfieldMetrics(
  geometry: IGeometryAdapter,
  region: SessionRegion,
  overlays: MapOverlayItem[]
): PlayfieldAreaMetrics {
  const baseRegion = geometry.createCircle(region.center, region.radiusKm, 72);
  const totalRegionKm2 = geometry.areaKm2(baseRegion);

  let remaining: Feature<Polygon | MultiPolygon> | null = baseRegion;

  for (const overlay of overlays) {
    if (!overlay.visible) continue;
    if (
      overlay.type === 'clue_pin' ||
      overlay.type === 'photo_clue' ||
      overlay.type === 'reachability'
    ) {
      continue;
    }

    try {
      const parsed = JSON.parse(overlay.geoJsonString);
      const features: Feature[] =
        parsed?.type === 'FeatureCollection'
          ? parsed.features || []
          : parsed?.type === 'Feature'
            ? [parsed]
            : [];

      for (const feat of features) {
        if (!remaining) break;
        if (feat.geometry?.type === 'Polygon' || feat.geometry?.type === 'MultiPolygon') {
          remaining = geometry.subtractPolygon(
            remaining,
            feat as Feature<Polygon | MultiPolygon>
          );
        }
      }
    } catch {
      // Ignore malformed GeoJSON cleanly
    }
  }

  const remainingAreaKm2 = geometry.areaKm2(remaining);
  const eliminatedAreaKm2 = Math.max(0, Math.round((totalRegionKm2 - remainingAreaKm2) * 100) / 100);
  const eliminatedPercent =
    totalRegionKm2 > 0
      ? Math.min(100, Math.max(0, Math.round((eliminatedAreaKm2 / totalRegionKm2) * 1000) / 10))
      : 0;

  return {
    totalRegionKm2,
    remainingAreaKm2,
    eliminatedAreaKm2,
    eliminatedPercent,
    remainingGeoJson: remaining,
  };
}
