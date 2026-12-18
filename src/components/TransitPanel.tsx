import { useEffect, useMemo, useState } from 'react';
import { Compass, Crosshair, Lock, Radar, TrainFront } from 'lucide-react';
import { TransitClientAdapter } from '../core/adapters/transit/TransitClientAdapter';
import type { MapProviderRenderProps, TransitDeparture, TransitStop } from '../core/adapters/types';
import type { GameSession, LatLng, SessionRegion, TransitMode } from '../core/types/game';

interface TransitPanelProps {
  session: GameSession | null;
  activeRegion: SessionRegion;
  pendingPoints: LatLng[];
  onSetPickMode: (mode: MapProviderRenderProps['interactivePickMode'], clearPoints?: boolean) => void;
  onAddReachabilityOverlay: (input: {
    type: string;
    label: string;
    source: 'auto' | 'manual';
    geoJsonString: string;
    style: { color: string; hatch?: boolean; opacity?: number };
  }) => Promise<void>;
}

const MODE_LABELS: Record<TransitMode, string> = {
  rail: 'Fernzug',
  regional: 'Regional',
  sbahn: 'S-Bahn',
  ubahn: 'U-Bahn',
  tram: 'Tram',
  bus: 'Bus',
  ferry: 'Fähre',
};

export function TransitPanel({
  session,
  activeRegion,
  pendingPoints,
  onSetPickMode,
  onAddReachabilityOverlay,
}: TransitPanelProps) {
  const transitAdapter = useMemo(() => new TransitClientAdapter(), []);
  const origin = pendingPoints[0] || activeRegion.suggestedStart.position;

  const [stops, setStops] = useState<TransitStop[]>([]);
  const [selectedStop, setSelectedStop] = useState<TransitStop | null>(null);
  const [departures, setDepartures] = useState<TransitDeparture[]>([]);
  const [departuresNote, setDeparturesNote] = useState<string>('');
  const [durationMinutes, setDurationMinutes] = useState<number>(
    session?.settings.hidingTimeMinutes ?? 45
  );
  const [selectedModes, setSelectedModes] = useState<TransitMode[]>(
    session?.settings.allowedTransitModes ?? ['rail', 'regional', 'sbahn', 'ubahn', 'tram', 'bus']
  );
  const [reachSummary, setReachSummary] = useState<{
    areaKm2: number;
    stopCount: number;
    sourceSummary: string;
  } | null>(null);
  const [loadingStops, setLoadingStops] = useState(false);
  const [loadingDeps, setLoadingDeps] = useState(false);
  const [loadingReach, setLoadingReach] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (session?.settings.allowedTransitModes) {
      setSelectedModes(session.settings.allowedTransitModes);
    }
    if (session?.settings.hidingTimeMinutes) {
      setDurationMinutes(session.settings.hidingTimeMinutes);
    }
  }, [session?.id, session?.settings.allowedTransitModes, session?.settings.hidingTimeMinutes]);

  const loadStops = async () => {
    setLoadingStops(true);
    setError(null);
    try {
      const list = await transitAdapter.getNearbyStops(origin, 3000);
      setStops(list);
      if (list[0]) {
        void loadDeparturesForStop(list[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Haltestellen konnten nicht geladen werden.');
    } finally {
      setLoadingStops(false);
    }
  };

  useEffect(() => {
    void loadStops();
  }, [origin.lat, origin.lng]);

  const loadDeparturesForStop = async (stop: TransitStop) => {
    setSelectedStop(stop);
    setLoadingDeps(true);
    setDeparturesNote('');
    try {
      const res = await transitAdapter.getDeparturesWithMeta(stop.id, 60);
      setDepartures(res.departures);
      setDeparturesNote(res.note);
    } catch (err) {
      setDepartures([]);
      setDeparturesNote(err instanceof Error ? err.message : 'Keine Abfahrtsdaten verfügbar.');
    } finally {
      setLoadingDeps(false);
    }
  };

  const toggleMode = (mode: TransitMode) => {
    const allowedInRoom = session?.settings.allowedTransitModes;
    if (allowedInRoom && !allowedInRoom.includes(mode)) return;
    setSelectedModes((prev) =>
      prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode]
    );
  };

  const handleComputeReachability = async () => {
    setLoadingReach(true);
    setError(null);
    try {
      const res = await transitAdapter.computeMaxReachability({
        origin,
        durationMinutes,
        allowedModes: selectedModes.length > 0 ? selectedModes : ['rail', 'regional'],
        sessionId: session?.id,
      });

      setReachSummary({
        areaKm2: res.areaKm2,
        stopCount: res.reachableStops.length,
        sourceSummary: res.sourceSummary,
      });

      if (session) {
        await onAddReachabilityOverlay({
          type: 'reachability',
          label: `Max. Reichweite (${durationMinutes} Min. · ${res.areaKm2.toLocaleString('de-DE')} km²)`,
          source: 'manual',
          geoJsonString: JSON.stringify(res.isochroneGeoJson),
          style: { color: '#1b998b', hatch: false, opacity: 0.24 },
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Maximal-Reichweite fehlgeschlagen.');
    } finally {
      setLoadingReach(false);
    }
  };

  const reachabilityAllowed = session ? session.settings.allowTransitReachability : true;

  return (
    <div className="panel-body">
      {error && (
        <div className="alert-banner" role="alert">
          {error}
        </div>
      )}

      {/* Origin & Stops */}
      <div className="section-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div className="section-title">
            <TrainFront size={16} />
            <span>Fahrplan & Nächste Haltestellen</span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onSetPickMode('transit_point', true)}
            >
              <Crosshair size={14} />
              <span>Punkt wählen</span>
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={loadingStops}
              onClick={loadStops}
            >
              {loadingStops ? 'Lade...' : 'Aktualisieren'}
            </button>
          </div>
        </div>

        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
          Bezugspunkt:{' '}
          <strong className="mono">
            {origin.lat.toFixed(4)}, {origin.lng.toFixed(4)}
          </strong>{' '}
          ({pendingPoints[0] ? 'Kartenklick' : activeRegion.suggestedStart.name})
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {stops.length === 0 && !loadingStops && (
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Keine Live-Haltestellen vom externen Fahrplan-Feed empfangen — die theoretische Maximal-Reichweite lässt sich trotzdem unten berechnen.
            </span>
          )}
          {stops.slice(0, 8).map((s) => (
            <button
              key={s.id}
              type="button"
              className={`map-chip ${selectedStop?.id === s.id ? 'active' : ''}`}
              onClick={() => loadDeparturesForStop(s)}
            >
              <span>{s.name}</span>
              {s.distanceMeters !== undefined && (
                <span className="mono" style={{ opacity: 0.75 }}>
                  {s.distanceMeters}m
                </span>
              )}
            </button>
          ))}
        </div>

        {selectedStop && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
            <strong style={{ fontSize: '0.86rem' }}>
              Abfahrten: {selectedStop.name}{' '}
              <span style={{ fontWeight: 400, fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                ({selectedStop.source})
              </span>
            </strong>

            {loadingDeps ? (
              <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                Lade Live-Abfahrten...
              </span>
            ) : departures.length > 0 ? (
              <div className="departures-list">
                {departures.slice(0, 10).map((dep, idx) => {
                  const timeStr = new Date(dep.when).toLocaleTimeString('de-DE', {
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  const delayMin = Math.round((dep.delaySeconds || 0) / 60);
                  return (
                    <div key={`${dep.tripId}-${idx}`} className="departure-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="role-badge lobby mono">{dep.lineName}</span>
                        <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>{dep.direction}</span>
                      </div>
                      <div className="mono" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem' }}>
                        <strong>{timeStr}</strong>
                        {delayMin > 0 && (
                          <span style={{ color: 'var(--brand-coral)', fontWeight: 700 }}>
                            +{delayMin}m
                          </span>
                        )}
                        {dep.platform && (
                          <span style={{ color: 'var(--text-muted)' }}>Gl. {dep.platform}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {departuresNote || 'Keine Abfahrten gefunden.'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Theoretical Max Reachability (Isochrone) */}
      <div className="section-box">
        <div className="section-title">
          <Radar size={16} />
          <span>Theoretisch maximal abgedecktes Gebiet</span>
        </div>

        {!reachabilityAllowed ? (
          <div className="alert-banner" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Lock size={16} />
            <span>
              In den Raumeinstellungen deaktiviert (Fair-Play-Regel: Keine automatische Reichweiten-Isochrone in dieser Runde).
            </span>
          </div>
        ) : (
          <>
            <div className="field">
              <label htmlFor="reach-mins">
                Verfügbare Reisezeit: <strong className="mono">{durationMinutes} Min.</strong>
              </label>
              <input
                id="reach-mins"
                type="range"
                min={10}
                max={180}
                step={5}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
              />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {(Object.keys(MODE_LABELS) as TransitMode[]).map((mode) => {
                const allowedInRoom = !session || session.settings.allowedTransitModes.includes(mode);
                const active = selectedModes.includes(mode) && allowedInRoom;
                return (
                  <button
                    key={mode}
                    type="button"
                    disabled={!allowedInRoom}
                    className={`map-chip ${active ? 'active' : ''}`}
                    onClick={() => toggleMode(mode)}
                  >
                    {MODE_LABELS[mode]}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="btn btn-emerald"
              disabled={loadingReach}
              onClick={handleComputeReachability}
            >
              <Compass size={16} />
              <span>
                {loadingReach
                  ? 'Berechne Isochrone...'
                  : session
                    ? 'Maximal-Gebiet als Kartenoverlay berechnen'
                    : 'Maximal-Gebiet testen'}
              </span>
            </button>

            {reachSummary && (
              <div className="info-banner">
                <strong>Erreichbares Gebiet:</strong> {reachSummary.areaKm2.toLocaleString('de-DE')} km² ·{' '}
                {reachSummary.stopCount} Knoten · {reachSummary.sourceSummary}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
