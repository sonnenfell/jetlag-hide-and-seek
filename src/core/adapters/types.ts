import type { Feature, Polygon, MultiPolygon, FeatureCollection, Point } from 'geojson';
import type {
  BoundingBox,
  GameSession,
  LatLng,
  MapOverlayItem,
  PlayerRole,
  SessionRegion,
  SessionSettings,
  TransitMode,
} from '../types/game';
import type { PluginManifest, StoredPluginRecord } from '../plugins/schema';

export type MapVisualMode = 'osm' | 'carto' | 'transit' | 'topo' | 'google' | 'google_hybrid' | string;

export interface IGeometryAdapter {
  readonly id: string;
  createCircle(center: LatLng, radiusKm: number, steps?: number): Feature<Polygon>;
  createBoundingBoxPolygon(bounds: BoundingBox): Feature<Polygon>;
  computeBoundingBox(center: LatLng, radiusKm: number): BoundingBox;
  createPerpendicularBisectorHalfPlane(
    pointA: LatLng,
    pointB: LatLng,
    keepSide: 'A' | 'B',
    bounds: BoundingBox
  ): Feature<Polygon>;
  createVoronoiCells(points: LatLng[], bounds: BoundingBox): FeatureCollection<Polygon>;
  subtractPolygon(
    base: Feature<Polygon | MultiPolygon>,
    exclude: Feature<Polygon | MultiPolygon>
  ): Feature<Polygon | MultiPolygon> | null;
  intersectPolygons(
    a: Feature<Polygon | MultiPolygon>,
    b: Feature<Polygon | MultiPolygon>
  ): Feature<Polygon | MultiPolygon> | null;
  unionPolygons(
    polygons: Array<Feature<Polygon | MultiPolygon>>
  ): Feature<Polygon | MultiPolygon> | null;
  bufferPoint(point: LatLng, radiusKm: number): Feature<Polygon>;
  areaKm2(feature: Feature<Polygon | MultiPolygon> | null): number;
  distanceKm(a: LatLng, b: LatLng): number;
  centroid(feature: Feature<Polygon | MultiPolygon>): LatLng;
  isPointInside(point: LatLng, area: Feature<Polygon | MultiPolygon>): boolean;
}

export interface WeatherForecastHour {
  time: string;
  temperatureC: number;
  precipitationProbability: number;
  precipitationMm: number;
  weatherCode: number;
  windSpeedKmh: number;
}

export interface WeatherSnapshot {
  provider: string;
  fetchedAt: number;
  location: LatLng;
  temperatureC: number;
  apparentTemperatureC: number;
  windSpeedKmh: number;
  precipitationMm: number;
  cloudCoverPct: number;
  weatherCode: number;
  weatherLabel: string;
  isDay: boolean;
  sunrise?: string;
  sunset?: string;
  radarTileUrlTemplate: string | null;
  radarTimestamp: number | null;
  hourly: WeatherForecastHour[];
}

export interface IWeatherAdapter {
  readonly id: string;
  getWeather(location: LatLng): Promise<WeatherSnapshot>;
}

export interface GeocodeResult {
  name: string;
  displayName: string;
  position: LatLng;
  provider: 'osm' | 'google';
  category?: string;
  placeId?: string;
  bounds?: BoundingBox;
}

export interface IGeocodingAdapter {
  readonly id: string;
  searchPlaces(query: string, preferredProvider?: 'osm' | 'google', center?: LatLng): Promise<GeocodeResult[]>;
  suggestStartPoint(center: LatLng, radiusKm: number): Promise<GeocodeResult | null>;
}

export interface TransitStop {
  id: string;
  name: string;
  position: LatLng;
  distanceMeters?: number;
  products: TransitMode[];
  source: string;
}

export interface TransitDeparture {
  tripId: string;
  lineName: string;
  product: TransitMode;
  direction: string;
  plannedWhen: string;
  when: string;
  delaySeconds: number;
  platform?: string;
}

export interface TransitReachabilityResult {
  origin: LatLng;
  durationMinutes: number;
  allowedModes: TransitMode[];
  reachableStops: Array<TransitStop & { estimatedMinutes: number; viaLine?: string }>;
  isochroneGeoJson: Feature<Polygon | MultiPolygon>;
  areaKm2: number;
  sourceSummary: string;
}

export interface ITransitAdapter {
  readonly id: string;
  getNearbyStops(center: LatLng, radiusMeters?: number): Promise<TransitStop[]>;
  getDepartures(stopId: string, durationMinutes?: number): Promise<TransitDeparture[]>;
  computeMaxReachability(params: {
    origin: LatLng;
    durationMinutes: number;
    allowedModes: TransitMode[];
  }): Promise<TransitReachabilityResult>;
}

export interface SessionJoinCredentials {
  sessionId: string;
  playerId: string;
  playerToken: string;
}

export interface CreateSessionInput {
  name: string;
  hostName: string;
  rulesetId: string;
  activePatchIds: string[];
  activePluginIds: string[];
  region: SessionRegion;
  settings: SessionSettings;
}

export interface JoinSessionInput {
  joinCode: string;
  displayName: string;
  role?: PlayerRole;
}

export interface ISessionRepositoryAdapter {
  readonly id: string;
  createSession(input: CreateSessionInput): Promise<{ session: GameSession; credentials: SessionJoinCredentials }>;
  joinSession(input: JoinSessionInput): Promise<{ session: GameSession; credentials: SessionJoinCredentials }>;
  getSession(sessionId: string, playerToken?: string): Promise<GameSession>;
  updateSession(
    sessionId: string,
    playerToken: string,
    patch: Partial<Pick<GameSession, 'name' | 'rulesetId' | 'activePatchIds' | 'activePluginIds' | 'region' | 'settings'>>
  ): Promise<GameSession>;
  updatePlayerState(
    sessionId: string,
    playerToken: string,
    update: { role?: PlayerRole; ready?: boolean }
  ): Promise<GameSession>;
  transitionStatus(
    sessionId: string,
    playerToken: string,
    nextStatus: GameSession['status']
  ): Promise<GameSession>;
  subscribeSession(
    sessionId: string,
    playerToken: string | undefined,
    onUpdate: (session: GameSession) => void,
    onError?: (err: Error) => void
  ): () => void;
  listPlugins(): Promise<StoredPluginRecord[]>;
  savePlugin(manifest: PluginManifest, playerToken?: string, authorName?: string): Promise<StoredPluginRecord>;
}

export interface MapProviderRenderProps {
  center: LatLng;
  zoom?: number;
  region: SessionRegion;
  overlays: MapOverlayItem[];
  visualMode: MapVisualMode;
  weatherRadarUrl: string | null;
  showWeatherRadar: boolean;
  customLayers: Array<{ id: string; name: string; tileUrl: string; attribution: string; maxZoom: number; opacity: number }>;
  interactivePickMode: 'none' | 'start_point' | 'circle_center' | 'polygon_point' | 'clue_pin' | 'transit_point';
  pendingPoints: LatLng[];
  onMapClick?: (point: LatLng) => void;
  focusPoint?: LatLng | null;
  googleMapsConfig?: { apiKey: string; mapId: string };
  onFallbackToOsm?: (reason: string) => void;
}

export type GeoPointFeature = Feature<Point>;
