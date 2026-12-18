import { useEffect, useMemo, useState } from 'react';
import {
  CloudRain,
  Compass,
  Crosshair,
  Map as MapIcon,
  Search,
  Sun,
  TrainFront,
  Wind,
} from 'lucide-react';
import type {
  IGeometryAdapter,
  MapProviderRenderProps,
  MapVisualMode,
  WeatherSnapshot,
} from '../core/adapters/types';
import type { LatLng, MapOverlayItem, SessionRegion } from '../core/types/game';
import type { MapLayerDefinition } from '../core/plugins/schema';
import { LeafletOsmAdapter } from '../core/adapters/maps/LeafletOsmAdapter';
import { GoogleMapsAdapter } from '../core/adapters/maps/GoogleMapsAdapter';
import { OpenMeteoAdapter } from '../core/adapters/weather/OpenMeteoAdapter';
import { GeocodingClientAdapter } from '../core/adapters/geocoding/GeocodingClientAdapter';
import { computePlayfieldMetrics } from '../core/game/overlayEngine';

interface MapStageProps {
  region: SessionRegion;
  overlays: MapOverlayItem[];
  geometry: IGeometryAdapter;
  pluginLayers: MapLayerDefinition[];
  interactivePickMode: MapProviderRenderProps['interactivePickMode'];
  pendingPoints: LatLng[];
  onMapClick?: (pt: LatLng) => void;
  onCancelPick?: () => void;
}

export function MapStage({
  region,
  overlays,
  geometry,
  pluginLayers,
  interactivePickMode,
  pendingPoints,
  onMapClick,
  onCancelPick,
}: MapStageProps) {
  const weatherAdapter = useMemo(() => new OpenMeteoAdapter(), []);
  const geocodingAdapter = useMemo(() => new GeocodingClientAdapter(), []);

  const [visualMode, setVisualMode] = useState<MapVisualMode>('osm');
  const [showWeatherRadar, setShowWeatherRadar] = useState(false);
  const [showWeatherHud, setShowWeatherHud] = useState(true);
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [googleConfig, setGoogleConfig] = useState<{ apiKey: string; mapId: string }>({
    apiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '',
    mapId: import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID',
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [focusPoint, setFocusPoint] = useState<LatLng | null>(null);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/maps-config')
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (cfg && cfg.apiKey) {
          setGoogleConfig({ apiKey: cfg.apiKey, mapId: cfg.mapId || 'DEMO_MAP_ID' });
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let active = true;
    setWeatherError(null);
    weatherAdapter
      .getWeather(region.center)
      .then((snap) => {
        if (active) setWeather(snap);
      })
      .catch((err) => {
        if (active) setWeatherError(err instanceof Error ? err.message : 'Wetter nicht verfügbar');
      });
    return () => {
      active = false;
    };
  }, [region.center.lat, region.center.lng, weatherAdapter]);

  const metrics = useMemo(
    () => computePlayfieldMetrics(geometry, region, overlays),
    [geometry, region, overlays]
  );

  const isGoogleMode = visualMode === 'google' || visualMode === 'google_hybrid';

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearchNotice(null);
    if (!searchQuery.trim()) return;
    try {
      const results = await geocodingAdapter.searchPlaces(
        searchQuery,
        isGoogleMode && googleConfig.apiKey ? 'google' : 'osm',
        region.center
      );
      if (results.length === 0) {
        setSearchNotice('Kein Ort gefunden.');
        return;
      }
      setFocusPoint(results[0].position);
      setSearchNotice(`Fokus: ${results[0].name}`);
    } catch (err) {
      setSearchNotice(err instanceof Error ? err.message : 'Ortsuche fehlgeschlagen.');
    }
  };

  const extraPluginLayers = pluginLayers.filter(
    (l) => !['osm', 'carto', 'transit', 'topo'].includes(l.id)
  );

  const renderProps: MapProviderRenderProps = {
    center: region.center,
    zoom: region.radiusKm > 100 ? 7 : region.radiusKm > 35 ? 9 : 11,
    region,
    overlays,
    visualMode,
    weatherRadarUrl: weather?.radarTileUrlTemplate ?? null,
    showWeatherRadar,
    customLayers: pluginLayers,
    interactivePickMode,
    pendingPoints,
    onMapClick,
    focusPoint,
    googleMapsConfig: googleConfig,
    onFallbackToOsm: () => setVisualMode('osm'),
  };

  return (
    <section className="panel-card map-stage-card" aria-label="Interaktive Spielkarte">
      <div className="map-toolbar">
        <div className="map-toggle-group" role="group" aria-label="Kartenprovider">
          <button
            type="button"
            className={`map-chip ${visualMode === 'osm' ? 'active' : ''}`}
            onClick={() => setVisualMode('osm')}
          >
            <MapIcon size={14} />
            <span>OSM</span>
          </button>
          <button
            type="button"
            className={`map-chip ${visualMode === 'carto' ? 'active' : ''}`}
            onClick={() => setVisualMode('carto')}
          >
            <span>Klar</span>
          </button>
          <button
            type="button"
            className={`map-chip ${visualMode === 'transit' ? 'active' : ''}`}
            onClick={() => setVisualMode('transit')}
          >
            <TrainFront size={14} />
            <span>ÖPNV-Netz</span>
          </button>
          <button
            type="button"
            className={`map-chip ${visualMode === 'topo' ? 'active' : ''}`}
            onClick={() => setVisualMode('topo')}
          >
            <span>Topo</span>
          </button>
          <button
            type="button"
            className={`map-chip ${visualMode === 'google' ? 'active' : ''}`}
            onClick={() => setVisualMode('google')}
          >
            <span>Google Maps</span>
          </button>
          <button
            type="button"
            className={`map-chip ${visualMode === 'google_hybrid' ? 'active' : ''}`}
            onClick={() => setVisualMode('google_hybrid')}
          >
            <span>Satellit</span>
          </button>
          {extraPluginLayers.map((layer) => (
            <button
              key={layer.id}
              type="button"
              className={`map-chip ${visualMode === layer.id ? 'active' : ''}`}
              onClick={() => setVisualMode(layer.id)}
            >
              <span>{layer.name}</span>
            </button>
          ))}
        </div>

        <div className="map-toggle-group">
          <button
            type="button"
            className={`map-chip ${showWeatherRadar ? 'active-weather' : ''}`}
            onClick={() => setShowWeatherRadar((v) => !v)}
            title="Live-Regenradar umschalten"
          >
            <CloudRain size={14} />
            <span>Regenradar</span>
          </button>
          <button
            type="button"
            className={`map-chip ${showWeatherHud ? 'active' : ''}`}
            onClick={() => setShowWeatherHud((v) => !v)}
          >
            <Sun size={14} />
            <span>Wetter-HUD</span>
          </button>
        </div>
      </div>

      <form className="map-search-bar" onSubmit={handleSearch}>
        <Search size={15} color="#64748b" />
        <input
          type="text"
          className="map-search-input"
          placeholder="Bahnhof, Stadtteil oder Adresse suchen..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <button type="submit" className="btn btn-secondary btn-sm">
          Suchen
        </button>
        {searchNotice && (
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{searchNotice}</span>
        )}
      </form>

      {interactivePickMode !== 'none' && (
        <div className="pick-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Crosshair size={16} />
            <span>
              <strong>Kartenauswahl aktiv:</strong> Klicke auf die Karte, um Koordinaten zu setzen ({pendingPoints.length} gewählt).
            </span>
          </div>
          {onCancelPick && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onCancelPick}>
              Abbrechen
            </button>
          )}
        </div>
      )}

      <div className="map-viewport">
        {isGoogleMode ? (
          <GoogleMapsAdapter {...renderProps} />
        ) : (
          <LeafletOsmAdapter {...renderProps} />
        )}

        {/* Jet Lag Broadcast Telemetry Overlay */}
        <div className="map-telemetry-pill">
          <div className="telemetry-item">
            <span>Suchgebiet übrig</span>
            <strong className="mono">{metrics.remainingAreaKm2.toLocaleString('de-DE')} km²</strong>
          </div>
          <div className="telemetry-divider" />
          <div className="telemetry-item">
            <span>Ausgeschlossen</span>
            <strong className="mono" style={{ color: 'var(--brand-coral)' }}>
              {metrics.eliminatedPercent} %
            </strong>
          </div>
          <div className="telemetry-divider" />
          <div className="telemetry-item">
            <span>Overlays</span>
            <strong className="mono">{overlays.filter((o) => o.visible).length}</strong>
          </div>
        </div>

        {/* Live Weather HUD */}
        {showWeatherHud && !(isGoogleMode && !googleConfig.apiKey) && (
          <div className="weather-hud-card" aria-label="Aktuelle Wetterdaten">
            {weather ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <strong style={{ fontSize: '0.86rem', color: 'var(--bg-navy)' }}>
                    {weather.weatherLabel}
                  </strong>
                  <span className="mono" style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                    {Math.round(weather.temperatureC)} °C
                  </span>
                </div>
                <div className="weather-hud-meta">
                  <span>
                    <Wind size={12} /> {Math.round(weather.windSpeedKmh)} km/h
                  </span>
                  <span>
                    <CloudRain size={12} /> {weather.precipitationMm} mm
                  </span>
                  <span>
                    <Compass size={12} /> Wolken {weather.cloudCoverPct}%
                  </span>
                </div>
              </>
            ) : (
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {weatherError || 'Lade Wetter...'}
              </span>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
