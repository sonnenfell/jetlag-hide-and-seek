import * as turf from '@turf/turf';
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import type { IGeometryAdapter } from '../types';
import type { BoundingBox, LatLng } from '../../types/game';
import { computeBoundsFromCenter } from '../../game/regionScaler';

export class TurfGeometryAdapter implements IGeometryAdapter {
  readonly id = 'turf-geometry-adapter';

  createCircle(center: LatLng, radiusKm: number, steps = 64): Feature<Polygon> {
    return turf.circle([center.lng, center.lat], Math.max(0.05, radiusKm), {
      steps,
      units: 'kilometers',
    });
  }

  createBoundingBoxPolygon(bounds: BoundingBox): Feature<Polygon> {
    return turf.bboxPolygon([bounds.west, bounds.south, bounds.east, bounds.north]);
  }

  computeBoundingBox(center: LatLng, radiusKm: number): BoundingBox {
    return computeBoundsFromCenter(center, radiusKm);
  }

  createPerpendicularBisectorHalfPlane(
    pointA: LatLng,
    pointB: LatLng,
    keepSide: 'A' | 'B',
    bounds: BoundingBox
  ): Feature<Polygon> {
    const midLng = (pointA.lng + pointB.lng) / 2;
    const midLat = (pointA.lat + pointB.lat) / 2;
    const midpoint = turf.point([midLng, midLat]);

    const ptA = turf.point([pointA.lng, pointA.lat]);
    const ptB = turf.point([pointB.lng, pointB.lat]);
    const bearingAB = turf.bearing(ptA, ptB);

    const spanKm = Math.max(
      200,
      turf.distance(
        turf.point([bounds.west, bounds.south]),
        turf.point([bounds.east, bounds.north]),
        { units: 'kilometers' }
      ) * 3
    );

    const lineStart = turf.destination(midpoint, spanKm, bearingAB + 90, { units: 'kilometers' });
    const lineEnd = turf.destination(midpoint, spanKm, bearingAB - 90, { units: 'kilometers' });

    const sideBearing = keepSide === 'A' ? bearingAB + 180 : bearingAB;
    const farCorner1 = turf.destination(lineStart, spanKm, sideBearing, { units: 'kilometers' });
    const farCorner2 = turf.destination(lineEnd, spanKm, sideBearing, { units: 'kilometers' });

    const halfPlane = turf.polygon([
      [
        lineStart.geometry.coordinates,
        lineEnd.geometry.coordinates,
        farCorner2.geometry.coordinates,
        farCorner1.geometry.coordinates,
        lineStart.geometry.coordinates,
      ],
    ]);

    const box = this.createBoundingBoxPolygon(bounds);
    const clipped = turf.intersect(turf.featureCollection([box, halfPlane]));
    if (clipped && clipped.geometry.type === 'Polygon') {
      return clipped as Feature<Polygon>;
    }
    return box;
  }

  createVoronoiCells(points: LatLng[], bounds: BoundingBox): FeatureCollection<Polygon> {
    const fc = turf.featureCollection(points.map((p) => turf.point([p.lng, p.lat])));
    const result = turf.voronoi(fc, {
      bbox: [bounds.west, bounds.south, bounds.east, bounds.north],
    });
    if (!result) {
      return turf.featureCollection([]);
    }
    return result as FeatureCollection<Polygon>;
  }

  subtractPolygon(
    base: Feature<Polygon | MultiPolygon>,
    exclude: Feature<Polygon | MultiPolygon>
  ): Feature<Polygon | MultiPolygon> | null {
    const res = turf.difference(turf.featureCollection([base, exclude]));
    return res ?? null;
  }

  intersectPolygons(
    a: Feature<Polygon | MultiPolygon>,
    b: Feature<Polygon | MultiPolygon>
  ): Feature<Polygon | MultiPolygon> | null {
    const res = turf.intersect(turf.featureCollection([a, b]));
    return res ?? null;
  }

  unionPolygons(
    polygons: Array<Feature<Polygon | MultiPolygon>>
  ): Feature<Polygon | MultiPolygon> | null {
    if (polygons.length === 0) return null;
    if (polygons.length === 1) return polygons[0];
    let acc: Feature<Polygon | MultiPolygon> = polygons[0];
    for (let i = 1; i < polygons.length; i += 1) {
      const merged = turf.union(turf.featureCollection([acc, polygons[i]]));
      if (merged) acc = merged;
    }
    return acc;
  }

  bufferPoint(point: LatLng, radiusKm: number): Feature<Polygon> {
    const buffered = turf.buffer(turf.point([point.lng, point.lat]), Math.max(0.05, radiusKm), {
      units: 'kilometers',
    });
    if (buffered && buffered.geometry.type === 'Polygon') {
      return buffered as Feature<Polygon>;
    }
    return this.createCircle(point, radiusKm);
  }

  areaKm2(feature: Feature<Polygon | MultiPolygon> | null): number {
    if (!feature) return 0;
    return Math.round((turf.area(feature) / 1_000_000) * 100) / 100;
  }

  distanceKm(a: LatLng, b: LatLng): number {
    return turf.distance([a.lng, a.lat], [b.lng, b.lat], { units: 'kilometers' });
  }

  centroid(feature: Feature<Polygon | MultiPolygon>): LatLng {
    const c = turf.centroid(feature);
    return {
      lng: c.geometry.coordinates[0],
      lat: c.geometry.coordinates[1],
    };
  }

  isPointInside(point: LatLng, area: Feature<Polygon | MultiPolygon>): boolean {
    return turf.booleanPointInPolygon(turf.point([point.lng, point.lat]), area);
  }
}
