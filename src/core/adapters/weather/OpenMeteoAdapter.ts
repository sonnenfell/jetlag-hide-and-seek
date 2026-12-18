import type { IWeatherAdapter, WeatherSnapshot } from '../types';
import type { LatLng } from '../../types/game';

export class OpenMeteoAdapter implements IWeatherAdapter {
  readonly id = 'open-meteo-rainviewer-adapter';

  async getWeather(location: LatLng): Promise<WeatherSnapshot> {
    const url = new URL('/api/weather', window.location.origin);
    url.searchParams.set('lat', location.lat.toFixed(4));
    url.searchParams.set('lng', location.lng.toFixed(4));
    const res = await fetch(url.toString());
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'Wetterdaten konnten nicht geladen werden.');
    }
    return data as WeatherSnapshot;
  }
}
