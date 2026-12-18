import type {
  IGeocodingAdapter,
  IGeometryAdapter,
  ISessionRepositoryAdapter,
  ITransitAdapter,
  IWeatherAdapter,
} from './types';

export class AdapterRegistry {
  private geometry?: IGeometryAdapter;
  private sessionRepo?: ISessionRepositoryAdapter;
  private weather?: IWeatherAdapter;
  private transit?: ITransitAdapter;
  private geocoding?: IGeocodingAdapter;

  registerGeometry(adapter: IGeometryAdapter): this {
    this.geometry = adapter;
    return this;
  }

  registerSessionRepository(adapter: ISessionRepositoryAdapter): this {
    this.sessionRepo = adapter;
    return this;
  }

  registerWeather(adapter: IWeatherAdapter): this {
    this.weather = adapter;
    return this;
  }

  registerTransit(adapter: ITransitAdapter): this {
    this.transit = adapter;
    return this;
  }

  registerGeocoding(adapter: IGeocodingAdapter): this {
    this.geocoding = adapter;
    return this;
  }

  getGeometry(): IGeometryAdapter {
    if (!this.geometry) throw new Error('Kein Geometrie-Adapter registriert.');
    return this.geometry;
  }

  getSessionRepository(): ISessionRepositoryAdapter {
    if (!this.sessionRepo) throw new Error('Kein Session-Repository-Adapter registriert.');
    return this.sessionRepo;
  }

  getWeather(): IWeatherAdapter | undefined {
    return this.weather;
  }

  getTransit(): ITransitAdapter | undefined {
    return this.transit;
  }

  getGeocoding(): IGeocodingAdapter | undefined {
    return this.geocoding;
  }
}

export const adapterRegistry = new AdapterRegistry();
