import type {
  ITransitAdapter,
  TransitDeparture,
  TransitReachabilityResult,
  TransitStop,
} from '../types';
import type { LatLng, TransitMode } from '../../types/game';

export class TransitClientAdapter implements ITransitAdapter {
  readonly id = 'foss-transit-client-adapter';

  async getNearbyStops(center: LatLng, radiusMeters = 2500): Promise<TransitStop[]> {
    const url = new URL('/api/transit/stops', window.location.origin);
    url.searchParams.set('lat', center.lat.toFixed(5));
    url.searchParams.set('lng', center.lng.toFixed(5));
    url.searchParams.set('radius', String(radiusMeters));
    const resp = await fetch(url.toString());
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error || 'Haltestellen konnten nicht geladen werden.');
    }
    return (data.stops || []) as TransitStop[];
  }

  async getDepartures(
    stopId: string,
    durationMinutes = 60
  ): Promise<{ departures: TransitDeparture[]; note?: string; source?: string } & any> {
    const url = new URL('/api/transit/departures', window.location.origin);
    url.searchParams.set('stopId', stopId);
    url.searchParams.set('duration', String(durationMinutes));
    const resp = await fetch(url.toString());
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error || 'Abfahrten konnten nicht geladen werden.');
    }
    return data.departures || [];
  }

  async getDeparturesWithMeta(
    stopId: string,
    durationMinutes = 60
  ): Promise<{ departures: TransitDeparture[]; note: string; source: string }> {
    const url = new URL('/api/transit/departures', window.location.origin);
    url.searchParams.set('stopId', stopId);
    url.searchParams.set('duration', String(durationMinutes));
    const resp = await fetch(url.toString());
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error || 'Abfahrten konnten nicht geladen werden.');
    }
    return {
      departures: (data.departures || []) as TransitDeparture[],
      note: String(data.note || ''),
      source: String(data.source || ''),
    };
  }

  async computeMaxReachability(params: {
    origin: LatLng;
    durationMinutes: number;
    allowedModes: TransitMode[];
    sessionId?: string;
  }): Promise<TransitReachabilityResult> {
    const resp = await fetch('/api/transit/reachability', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error || 'Reichweiten-Berechnung fehlgeschlagen.');
    }
    return data as TransitReachabilityResult;
  }
}
