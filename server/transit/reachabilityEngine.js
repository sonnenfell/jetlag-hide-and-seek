import * as turf from '@turf/turf';

const MODE_SPEED_KMH = {
  rail: 105,
  regional: 68,
  sbahn: 42,
  ubahn: 32,
  tram: 21,
  bus: 22,
  ferry: 18,
};

const MODE_WAIT_PENALTY_MIN = {
  rail: 10,
  regional: 8,
  sbahn: 5,
  ubahn: 4,
  tram: 4,
  bus: 6,
  ferry: 12,
};

export function mapTransportRestProducts(productsObj = {}) {
  const out = [];
  if (productsObj.nationalExpress || productsObj.national) out.push('rail');
  if (productsObj.regionalExpress || productsObj.regional) out.push('regional');
  if (productsObj.suburban) out.push('sbahn');
  if (productsObj.subway) out.push('ubahn');
  if (productsObj.tram) out.push('tram');
  if (productsObj.bus) out.push('bus');
  if (productsObj.ferry) out.push('ferry');
  return out.length > 0 ? out : ['regional', 'bus'];
}

export function mapTransportRestLineProduct(product) {
  if (product === 'nationalExpress' || product === 'national') return 'rail';
  if (product === 'regionalExpress' || product === 'regional') return 'regional';
  if (product === 'suburban') return 'sbahn';
  if (product === 'subway') return 'ubahn';
  if (product === 'tram') return 'tram';
  if (product === 'ferry') return 'ferry';
  return 'bus';
}

export async function fetchNearbyStops(lat, lng, radiusMeters = 2500) {
  const clampedRadius = Math.min(Math.max(Number(radiusMeters) || 2500, 300), 15000);
  try {
    const dbUrl = new URL('https://v6.db.transport.rest/locations/nearby');
    dbUrl.searchParams.set('latitude', String(lat));
    dbUrl.searchParams.set('longitude', String(lng));
    dbUrl.searchParams.set('distance', String(clampedRadius));
    dbUrl.searchParams.set('results', '12');
    dbUrl.searchParams.set('stops', 'true');
    dbUrl.searchParams.set('poi', 'false');

    const resp = await fetch(dbUrl.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5500),
    });
    if (resp.ok) {
      const list = await resp.json();
      if (Array.isArray(list) && list.length > 0) {
        return list
          .filter((s) => s.location && s.name)
          .map((s) => ({
            id: String(s.id),
            name: s.name,
            position: { lat: s.location.latitude, lng: s.location.longitude },
            distanceMeters: typeof s.distance === 'number' ? Math.round(s.distance) : undefined,
            products: mapTransportRestProducts(s.products),
            source: 'v6.db.transport.rest',
          }));
      }
    }
  } catch {
    // Fall through to Overpass API
  }

  try {
    const q = `[out:json][timeout:6];(node["railway"~"station|halt|tram_stop"](around:${clampedRadius},${lat},${lng});node["highway"="bus_stop"](around:${Math.min(1800, clampedRadius)},${lat},${lng}););out center 12;`;
    const resp = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(q)}`,
      signal: AbortSignal.timeout(6500),
    });
    if (resp.ok) {
      const data = await resp.json();
      const elements = (data.elements || []).filter((e) => e.tags?.name && e.lat && e.lon);
      return elements.slice(0, 12).map((el) => {
        const products = [];
        if (el.tags.railway === 'station') products.push('rail', 'regional', 'sbahn');
        else if (el.tags.railway === 'halt') products.push('regional', 'sbahn');
        else if (el.tags.railway === 'tram_stop') products.push('tram');
        if (el.tags.highway === 'bus_stop') products.push('bus');
        const distKm = turf.distance([lng, lat], [el.lon, el.lat], { units: 'kilometers' });
        return {
          id: `osm:${el.id}`,
          name: el.tags.name,
          position: { lat: el.lat, lng: el.lon },
          distanceMeters: Math.round(distKm * 1000),
          products: products.length > 0 ? products : ['bus'],
          source: 'OpenStreetMap Overpass',
        };
      });
    }
  } catch {
    // Return empty cleanly
  }

  return [];
}

export async function fetchStopDepartures(stopId, durationMinutes = 60) {
  if (!stopId || String(stopId).startsWith('osm:')) {
    return {
      departures: [],
      source: 'OpenStreetMap Overpass',
      note: 'Für diese Station liegen nur geografische Haltestellendaten vor (kein Echtzeit-Abfahrtsfeed in dieser Region).',
    };
  }

  try {
    const url = new URL(
      `https://v6.db.transport.rest/stops/${encodeURIComponent(stopId)}/departures`
    );
    url.searchParams.set('duration', String(Math.min(Math.max(Number(durationMinutes) || 60, 10), 180)));
    url.searchParams.set('results', '20');

    const resp = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6500),
    });
    if (!resp.ok) {
      return {
        departures: [],
        source: 'v6.db.transport.rest',
        note: `Fahrplandienst meldete Status ${resp.status}.`,
      };
    }
    const payload = await resp.json();
    const rawList = Array.isArray(payload?.departures)
      ? payload.departures
      : Array.isArray(payload)
        ? payload
        : [];
    const departures = rawList
      .filter((d) => d.line && (d.when || d.plannedWhen))
      .map((d) => ({
        tripId: String(d.tripId || `${d.line?.name}-${d.plannedWhen}`),
        lineName: d.line?.name || 'Linie',
        product: mapTransportRestLineProduct(d.line?.product),
        direction: d.direction || 'Unbekanntes Ziel',
        plannedWhen: d.plannedWhen || d.when,
        when: d.when || d.plannedWhen,
        delaySeconds: typeof d.delay === 'number' ? d.delay : 0,
        platform: d.platform || d.plannedPlatform || undefined,
      }));

    return {
      departures,
      source: 'v6.db.transport.rest',
      note: departures.length === 0 ? 'Aktuell keine Abfahrten im Zeitfenster gemeldet.' : '',
    };
  } catch {
    return {
      departures: [],
      source: 'v6.db.transport.rest',
      note: 'Abfahrten konnten wegen Zeitüberschreitung nicht geladen werden.',
    };
  }
}

/**
 * Pure deterministic Turf.js isochrone builder for theoretical max reachability.
 */
export function computeMaxReachabilityFromData({
  origin,
  durationMinutes,
  allowedModes = ['rail', 'regional', 'sbahn', 'ubahn', 'tram', 'bus', 'ferry'],
  stops = [],
  sourceSummary = 'Fahrplan + Turf.js Isochronen-Modell',
}) {
  const clampedMinutes = Math.min(Math.max(Number(durationMinutes) || 45, 10), 240);
  const modeSet = new Set(allowedModes);

  // Walking baseline around origin (4.8 km/h)
  const walkRadiusKm = Math.max(0.4, (clampedMinutes / 60) * 4.8);
  const polygons = [
    turf.circle([origin.lng, origin.lat], walkRadiusKm, {
      steps: 48,
      units: 'kilometers',
    }),
  ];

  // Determine fastest allowed transit mode available from origin/stops
  const bestSpeed = allowedModes.reduce((max, m) => Math.max(max, MODE_SPEED_KMH[m] || 0), 0);
  const reachableStops = [];

  for (const stop of stops) {
    const matchingModes = (stop.products || []).filter((p) => modeSet.has(p));
    if (matchingModes.length === 0) continue;

    const distKm = turf.distance([origin.lng, origin.lat], [stop.position.lng, stop.position.lat], {
      units: 'kilometers',
    });
    const walkToStopMin = (distKm / 4.8) * 60;
    const stopFastestMode = matchingModes.reduce(
      (best, m) => ((MODE_SPEED_KMH[m] || 0) > (MODE_SPEED_KMH[best] || 0) ? m : best),
      matchingModes[0]
    );
    const waitMin = MODE_WAIT_PENALTY_MIN[stopFastestMode] ?? 6;
    const remainingRideMin = clampedMinutes - walkToStopMin - waitMin;

    if (remainingRideMin > 3) {
      const rideKm = (remainingRideMin / 60) * (MODE_SPEED_KMH[stopFastestMode] || 20);
      // Cap single-leg envelope realistically by transit corridor factor (0.72)
      const effectiveRadiusKm = Math.max(0.8, rideKm * 0.72);
      polygons.push(
        turf.circle([stop.position.lng, stop.position.lat], effectiveRadiusKm, {
          steps: 40,
          units: 'kilometers',
        })
      );
      reachableStops.push({
        ...stop,
        estimatedMinutes: Math.round(walkToStopMin + waitMin),
        viaLine: stopFastestMode.toUpperCase(),
      });
    }
  }

  // If no stops were found nearby, still project theoretical envelope from best allowed mode
  if (reachableStops.length === 0 && bestSpeed > 0) {
    const fastestAllowed = allowedModes.reduce(
      (best, m) => ((MODE_SPEED_KMH[m] || 0) > (MODE_SPEED_KMH[best] || 0) ? m : best),
      allowedModes[0]
    );
    const waitMin = MODE_WAIT_PENALTY_MIN[fastestAllowed] ?? 8;
    const rideMin = Math.max(0, clampedMinutes - waitMin);
    const theoreticalKm = Math.max(walkRadiusKm, (rideMin / 60) * bestSpeed * 0.65);
    polygons.push(
      turf.circle([origin.lng, origin.lat], theoreticalKm, {
        steps: 56,
        units: 'kilometers',
      })
    );
  }

  let combined = polygons[0];
  for (let i = 1; i < polygons.length; i += 1) {
    const merged = turf.union(turf.featureCollection([combined, polygons[i]]));
    if (merged) combined = merged;
  }

  const areaKm2 = Math.round((turf.area(combined) / 1_000_000) * 100) / 100;

  return {
    origin,
    durationMinutes: clampedMinutes,
    allowedModes,
    reachableStops: reachableStops.slice(0, 12),
    isochroneGeoJson: combined,
    areaKm2,
    sourceSummary,
  };
}

export async function computeLiveMaxReachability({ origin, durationMinutes, allowedModes }) {
  const stops = await fetchNearbyStops(origin.lat, origin.lng, 4500);
  return computeMaxReachabilityFromData({
    origin,
    durationMinutes,
    allowedModes,
    stops,
    sourceSummary:
      stops.length > 0
        ? `Live-Haltestellen (${stops[0].source}) + Turf.js Isochrone`
        : 'Theoretisches Geschwindigkeitsmodell + Turf.js Isochrone',
  });
}
