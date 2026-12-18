import { useEffect, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import type { MapProviderRenderProps } from '../types';

function GoogleOverlaysLayer({
  region,
  overlays,
  weatherRadarUrl,
  showWeatherRadar,
  pendingPoints,
  onMapClick,
}: Pick<
  MapProviderRenderProps,
  'region' | 'overlays' | 'weatherRadarUrl' | 'showWeatherRadar' | 'pendingPoints' | 'onMapClick'
>) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    const listener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
      if (e.latLng && onMapClick) {
        onMapClick({ lat: e.latLng.lat(), lng: e.latLng.lng() });
      }
    });
    return () => listener.remove();
  }, [map, onMapClick]);

  useEffect(() => {
    if (!map) return;
    map.setCenter(region.center);
  }, [map, region.center.lat, region.center.lng]);

  // Region circle + GeoJSON Data overlays
  useEffect(() => {
    if (!map) return;

    const regionCircle = new google.maps.Circle({
      map,
      center: region.center,
      radius: region.radiusKm * 1000,
      strokeColor: '#0f2942',
      strokeOpacity: 0.9,
      strokeWeight: 2,
      fillColor: '#1d6fa5',
      fillOpacity: 0.05,
      clickable: false,
    });

    const dataLayer = new google.maps.Data({ map });
    for (const ov of overlays) {
      if (!ov.visible) continue;
      try {
        const parsed = JSON.parse(ov.geoJsonString);
        const features = dataLayer.addGeoJson(parsed);
        for (const f of features) {
          f.setProperty('__color', ov.style?.color || '#e63946');
          f.setProperty('__opacity', ov.style?.opacity ?? 0.35);
        }
      } catch {
        // Skip invalid geometry safely
      }
    }

    dataLayer.setStyle((feature) => ({
      strokeColor: (feature.getProperty('__color') as string) || '#e63946',
      strokeWeight: 2,
      fillColor: (feature.getProperty('__color') as string) || '#e63946',
      fillOpacity: Number(feature.getProperty('__opacity') ?? 0.35),
    }));

    return () => {
      regionCircle.setMap(null);
      dataLayer.setMap(null);
    };
  }, [map, region, overlays]);

  // RainViewer weather radar overlay
  useEffect(() => {
    if (!map) return;
    if (!showWeatherRadar || !weatherRadarUrl) {
      map.overlayMapTypes.clear();
      return;
    }

    const radarType = new google.maps.ImageMapType({
      getTileUrl: (coord, zoom) =>
        weatherRadarUrl
          .replace('{z}', String(zoom))
          .replace('{x}', String(coord.x))
          .replace('{y}', String(coord.y)),
      tileSize: new google.maps.Size(256, 256),
      opacity: 0.62,
      name: 'Wetterradar',
    });

    map.overlayMapTypes.clear();
    map.overlayMapTypes.push(radarType);

    return () => {
      map.overlayMapTypes.clear();
    };
  }, [map, showWeatherRadar, weatherRadarUrl]);

  return (
    <>
      {pendingPoints.map((pt, idx) => (
        <AdvancedMarker key={`pending-${idx}`} position={pt} title={`Punkt #${idx + 1}`}>
          <Pin background="#1d6fa5" borderColor="#0f2942" glyphColor="#ffffff" glyphText={`${idx + 1}`} />
        </AdvancedMarker>
      ))}
    </>
  );
}

export function GoogleMapsAdapter(props: MapProviderRenderProps) {
  const [authError, setAuthError] = useState<string | null>(null);
  const [showStartInfo, setShowStartInfo] = useState(false);

  const apiKey =
    props.googleMapsConfig?.apiKey || import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const mapId =
    props.googleMapsConfig?.mapId || import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID';

  useEffect(() => {
    const win = window as unknown as { gm_authFailure?: () => void };
    const previous = win.gm_authFailure;
    win.gm_authFailure = () => {
      setAuthError(
        'Google Maps Authentifizierung fehlgeschlagen (gm_authFailure). Bitte API-Key-Einschränkungen und aktivierte Dienste prüfen.'
      );
    };
    return () => {
      win.gm_authFailure = previous;
    };
  }, []);

  if (!apiKey || authError) {
    return (
      <div
        role="alert"
        className="alert-banner"
        style={{
          margin: 18,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div>
          <strong>Google Maps ist aktuell nicht konfiguriert:</strong>{' '}
          {authError ||
            'Es ist kein VITE_GOOGLE_MAPS_API_KEY in der Umgebung hinterlegt. Du kannst jederzeit kostenfrei mit OpenStreetMap spielen oder einen eigenen Key in .env ergänzen.'}
        </div>
        {props.onFallbackToOsm && (
          <div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => props.onFallbackToOsm?.('Wechsel zu OpenStreetMap')}
            >
              Zurück zu OpenStreetMap wechseln
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} language="de" region="DE">
      <div style={{ width: '100%', height: '100%', minHeight: '480px' }}>
        <Map
          defaultCenter={props.region.center}
          defaultZoom={props.zoom ?? 11}
          mapId={mapId}
          mapTypeId={props.visualMode === 'google_hybrid' ? 'hybrid' : 'roadmap'}
          internalUsageAttributionIds={['gmp_git_agentskills_v1']}
          gestureHandling="greedy"
          style={{ width: '100%', height: '100%' }}
        >
          <AdvancedMarker
            position={props.region.suggestedStart.position}
            title={props.region.suggestedStart.name}
            onClick={() => setShowStartInfo(true)}
          >
            <Pin background="#e9b44c" borderColor="#0f2942" glyphColor="#0f2942" glyphText="S" />
          </AdvancedMarker>

          {showStartInfo && (
            <InfoWindow
              position={props.region.suggestedStart.position}
              onCloseClick={() => setShowStartInfo(false)}
            >
              <div style={{ maxWidth: 240 }}>
                <strong>{props.region.suggestedStart.name}</strong>
                <p style={{ margin: '4px 0 0', fontSize: '0.82rem' }}>
                  {props.region.suggestedStart.reason}
                </p>
              </div>
            </InfoWindow>
          )}

          <GoogleOverlaysLayer
            region={props.region}
            overlays={props.overlays}
            weatherRadarUrl={props.weatherRadarUrl}
            showWeatherRadar={props.showWeatherRadar}
            pendingPoints={props.pendingPoints}
            onMapClick={props.onMapClick}
          />
        </Map>
      </div>
    </APIProvider>
  );
}
