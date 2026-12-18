import type { GeocodeResult, IGeocodingAdapter } from '../types';
import type { LatLng } from '../../types/game';

export class GeocodingClientAdapter implements IGeocodingAdapter {
  readonly id = 'hybrid-geocoding-adapter';

  async searchPlaces(
    query: string,
    preferredProvider: 'osm' | 'google' = 'osm',
    center?: LatLng
  ): Promise<GeocodeResult[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    if (preferredProvider === 'google') {
      const resp = await fetch('/api/places/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: trimmed, center }),
      });
      if (resp.ok) {
        const data = await resp.json();
        return (data?.places ?? [])
          .filter((p: { location?: { latitude?: number; longitude?: number } }) => p.location)
          .map(
            (p: {
              id: string;
              displayName?: { text?: string };
              formattedAddress?: string;
              location: { latitude: number; longitude: number };
            }) => ({
              name: p.displayName?.text || trimmed,
              displayName: p.formattedAddress || p.displayName?.text || trimmed,
              position: { lat: p.location.latitude, lng: p.location.longitude },
              provider: 'google' as const,
              placeId: p.id,
            })
          );
      }
    }

    const url = new URL('/api/geocode', window.location.origin);
    url.searchParams.set('address', trimmed);
    url.searchParams.set('provider', preferredProvider);
    const resp = await fetch(url.toString());
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error || 'Ortsabfrage fehlgeschlagen.');
    }
    return (data.results || []) as GeocodeResult[];
  }

  async suggestStartPoint(center: LatLng, radiusKm: number): Promise<GeocodeResult | null> {
    const url = new URL('/api/geocode/suggest-start', window.location.origin);
    url.searchParams.set('lat', String(center.lat));
    url.searchParams.set('lng', String(center.lng));
    url.searchParams.set('radiusKm', String(radiusKm));
    const resp = await fetch(url.toString());
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => null);
    return (data?.suggestion as GeocodeResult) ?? null;
  }
}
