import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { MapProviderRenderProps } from '../types';

function ensureHatchSvgDefs(mapContainer: HTMLElement, overlays: MapProviderRenderProps['overlays']) {
  const svg = mapContainer.querySelector('svg.leaflet-zoom-animated');
  if (!svg) return;
  let defs = svg.querySelector('defs');
  if (!defs) {
    defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    svg.prepend(defs);
  }

  for (const ov of overlays) {
    if (!ov.style?.hatch) continue;
    const patId = `jetlag-hatch-${ov.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    if (defs.querySelector(`#${patId}`)) continue;
    const pattern = document.createElementNS('http://www.w3.org/2000/svg', 'pattern');
    pattern.setAttribute('id', patId);
    pattern.setAttribute('width', '10');
    pattern.setAttribute('height', '10');
    pattern.setAttribute('patternTransform', 'rotate(45 0 0)');
    pattern.setAttribute('patternUnits', 'userSpaceOnUse');

    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('width', '10');
    rect.setAttribute('height', '10');
    rect.setAttribute('fill', ov.style.color || '#e63946');
    rect.setAttribute('fill-opacity', String(Math.max(0.1, (ov.style.opacity ?? 0.35) * 0.45)));
    pattern.appendChild(rect);

    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', '0');
    line.setAttribute('y1', '0');
    line.setAttribute('x2', '0');
    line.setAttribute('y2', '10');
    line.setAttribute('stroke', ov.style.color || '#e63946');
    line.setAttribute('stroke-width', '3.5');
    line.setAttribute('stroke-opacity', '0.68');
    pattern.appendChild(line);

    defs.appendChild(pattern);
  }
}

export function LeafletOsmAdapter({
  center,
  zoom = 11,
  region,
  overlays,
  visualMode,
  weatherRadarUrl,
  showWeatherRadar,
  customLayers,
  interactivePickMode,
  pendingPoints,
  onMapClick,
  focusPoint,
}: MapProviderRenderProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const transitLayerRef = useRef<L.TileLayer | null>(null);
  const radarLayerRef = useRef<L.TileLayer | null>(null);
  const overlaysGroupRef = useRef<L.LayerGroup | null>(null);
  const regionGroupRef = useRef<L.LayerGroup | null>(null);
  const onClickRef = useRef(onMapClick);
  onClickRef.current = onMapClick;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = L.map(el, {
      center: [center.lat, center.lng],
      zoom,
      zoomControl: true,
      preferCanvas: false,
    });

    const regionGroup = L.layerGroup().addTo(map);
    const overlaysGroup = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onClickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng });
    });

    mapRef.current = map;
    regionGroupRef.current = regionGroup;
    overlaysGroupRef.current = overlaysGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      baseLayerRef.current = null;
      transitLayerRef.current = null;
      radarLayerRef.current = null;
      overlaysGroupRef.current = null;
      regionGroupRef.current = null;
    };
  }, []);

  // Center / focus updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (focusPoint) {
      map.setView([focusPoint.lat, focusPoint.lng], Math.max(map.getZoom(), 13), { animate: true });
    }
  }, [focusPoint]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([region.center.lat, region.center.lng], zoom);
  }, [region.center.lat, region.center.lng, region.radiusKm]);

  // Base tile layer + transit layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
      baseLayerRef.current = null;
    }
    if (transitLayerRef.current) {
      map.removeLayer(transitLayerRef.current);
      transitLayerRef.current = null;
    }

    const pluginLayer = customLayers.find((l) => l.id === visualMode);
    let url = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    let attribution = '© OpenStreetMap-Mitwirkende';
    let maxZoom = 19;

    if (visualMode === 'carto') {
      url = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
      attribution = '© OpenStreetMap-Mitwirkende, © CARTO';
      maxZoom = 20;
    } else if (visualMode === 'topo') {
      url = 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png';
      attribution = '© OpenTopoMap (CC-BY-SA), © OpenStreetMap-Mitwirkende';
      maxZoom = 17;
    } else if (pluginLayer && pluginLayer.id !== 'transit') {
      url = pluginLayer.tileUrl;
      attribution = pluginLayer.attribution;
      maxZoom = pluginLayer.maxZoom;
    }

    baseLayerRef.current = L.tileLayer(url, { attribution, maxZoom }).addTo(map);

    if (visualMode === 'transit') {
      transitLayerRef.current = L.tileLayer(
        'https://{s}.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png',
        {
          attribution: '© OpenRailwayMap & OpenStreetMap-Mitwirkende',
          maxZoom: 19,
          opacity: 0.85,
        }
      ).addTo(map);
    }
  }, [visualMode, customLayers]);

  // Weather radar layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (radarLayerRef.current) {
      map.removeLayer(radarLayerRef.current);
      radarLayerRef.current = null;
    }
    if (showWeatherRadar && weatherRadarUrl) {
      radarLayerRef.current = L.tileLayer(weatherRadarUrl, {
        attribution: '© RainViewer Wetterradar',
        opacity: 0.62,
        zIndex: 450,
      }).addTo(map);
    }
  }, [showWeatherRadar, weatherRadarUrl]);

  // Region boundary & suggested start marker
  useEffect(() => {
    const group = regionGroupRef.current;
    if (!group) return;
    group.clearLayers();

    L.circle([region.center.lat, region.center.lng], {
      radius: region.radiusKm * 1000,
      color: '#0f2942',
      weight: 2.5,
      dashArray: '8 6',
      fillOpacity: 0.03,
      fillColor: '#1d6fa5',
      interactive: false,
    }).addTo(group);

    const startPin = L.circleMarker(
      [region.suggestedStart.position.lat, region.suggestedStart.position.lng],
      {
        radius: 8,
        color: '#0f2942',
        weight: 2,
        fillColor: '#e9b44c',
        fillOpacity: 1,
      }
    ).bindPopup(
      `<strong>Startpunkt: ${region.suggestedStart.name}</strong><br/><small>${region.suggestedStart.reason}</small>`
    );
    startPin.addTo(group);

    pendingPoints.forEach((pt, idx) => {
      L.circleMarker([pt.lat, pt.lng], {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: '#1d6fa5',
        fillOpacity: 1,
      })
        .bindTooltip(`Punkt #${idx + 1}`, { permanent: true, direction: 'top' })
        .addTo(group);
    });
  }, [region, pendingPoints]);

  // Playfield GeoJSON overlays
  useEffect(() => {
    const map = mapRef.current;
    const group = overlaysGroupRef.current;
    const el = containerRef.current;
    if (!map || !group || !el) return;
    group.clearLayers();

    for (const ov of overlays) {
      if (!ov.visible) continue;
      try {
        const parsed = JSON.parse(ov.geoJsonString);
        const patId = `jetlag-hatch-${ov.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
        const layer = L.geoJSON(parsed, {
          style: () => ({
            color: ov.style?.color || '#e63946',
            weight: ov.type === 'reachability' ? 2.5 : 2,
            dashArray: ov.type === 'reachability' ? '5 4' : undefined,
            fillColor: ov.style?.hatch ? `url(#${patId})` : ov.style?.color || '#e63946',
            fillOpacity: ov.style?.hatch ? 1 : (ov.style?.opacity ?? 0.32),
          }),
          pointToLayer: (_feat, latlng) =>
            L.circleMarker(latlng, {
              radius: 8,
              color: '#0f2942',
              weight: 2,
              fillColor: ov.style?.color || '#1b998b',
              fillOpacity: 0.95,
            }),
          onEachFeature: (_feat, lyr) => {
            lyr.bindPopup(`<strong>${ov.label}</strong><br/><small>${ov.source === 'auto' ? 'Automatisch' : 'Manuell'}</small>`);
          },
        });
        layer.addTo(group);
      } catch {
        // Skip invalid geometry safely
      }
    }

    ensureHatchSvgDefs(el, overlays);
  }, [overlays]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: '100%',
        minHeight: '480px',
        cursor: interactivePickMode !== 'none' ? 'crosshair' : 'grab',
      }}
      aria-label="OpenStreetMap Spielkarte"
    />
  );
}
