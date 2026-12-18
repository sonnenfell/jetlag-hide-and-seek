import { useState } from 'react';
import { Crosshair, Eye, EyeOff, Layers, MapPin, Plus, Trash2 } from 'lucide-react';
import type { IGeometryAdapter, MapProviderRenderProps } from '../core/adapters/types';
import type { GameSession, LatLng } from '../core/types/game';
import {
  buildPinOverlayFeature,
  buildPolygonOverlayFeature,
  buildRadarOverlayFeature,
  buildTentaclesOverlayCollection,
  buildThermometerOverlayFeature,
  computePlayfieldMetrics,
} from '../core/game/overlayEngine';
import { scaleRegionParameters } from '../core/game/regionScaler';

interface OverlaysPanelProps {
  session: GameSession | null;
  geometry: IGeometryAdapter;
  pendingPoints: LatLng[];
  pickMode: MapProviderRenderProps['interactivePickMode'];
  onSetPickMode: (mode: MapProviderRenderProps['interactivePickMode'], clearPoints?: boolean) => void;
  onAddOverlay: (input: {
    type: string;
    label: string;
    source: 'auto' | 'manual';
    geoJsonString: string;
    style: { color: string; hatch?: boolean; opacity?: number };
  }) => Promise<void>;
  onToggleOverlay: (overlayId: string, visible: boolean) => Promise<void>;
  onDeleteOverlay: (overlayId: string) => Promise<void>;
}

export function OverlaysPanel({
  session,
  geometry,
  pendingPoints,
  pickMode,
  onSetPickMode,
  onAddOverlay,
  onToggleOverlay,
  onDeleteOverlay,
}: OverlaysPanelProps) {
  const [tool, setTool] = useState<'radar' | 'thermometer' | 'tentacles' | 'polygon' | 'pin'>('radar');
  const [radarRadiusKm, setRadarRadiusKm] = useState<number>(5);
  const [radarHit, setRadarHit] = useState<boolean>(false);
  const [thermoResult, setThermoResult] = useState<'warmer' | 'colder'>('warmer');
  const [tentaclesRadiusKm, setTentaclesRadiusKm] = useState<number>(5);
  const [tentaclesWinnerIdx, setTentaclesWinnerIdx] = useState<number>(0);
  const [pinLabel, setPinLabel] = useState('Direkter Hinweis');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!session) {
    return (
      <div className="panel-body">
        <div className="info-banner">
          Erstelle oder betrete zuerst einen Spielraum im Tab <strong>Lobby & Setup</strong>, um Spielfeld-Overlays für alle Mitspieler zu zeichnen und zu synchronisieren.
        </div>
      </div>
    );
  }

  const scaled = scaleRegionParameters(session.region.radiusKm);
  const metrics = computePlayfieldMetrics(geometry, session.region, session.overlays);

  const createRadar = async () => {
    const center = pendingPoints[0] || session.region.suggestedStart.position;
    setBusy(true);
    setError(null);
    try {
      const built = buildRadarOverlayFeature(
        geometry,
        center,
        radarRadiusKm,
        session.region,
        radarHit
      );
      await onAddOverlay({
        type: built.type,
        label: built.label,
        source: 'manual',
        geoJsonString: JSON.stringify(built.feature),
        style: {
          color: radarHit ? '#1d6fa5' : '#e63946',
          hatch: true,
          opacity: 0.34,
        },
      });
      onSetPickMode('none', true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Radar-Overlay fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const createThermometer = async () => {
    if (pendingPoints.length < 2) {
      setError('Bitte 2 Punkte auf der Karte markieren (Start und Ziel der Bewegung).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const built = buildThermometerOverlayFeature(
        geometry,
        pendingPoints[0],
        pendingPoints[1],
        thermoResult,
        session.region
      );
      await onAddOverlay({
        type: 'thermometer',
        label: built.label,
        source: 'manual',
        geoJsonString: JSON.stringify(built.feature),
        style: { color: '#d97706', hatch: true, opacity: 0.34 },
      });
      onSetPickMode('none', true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Thermometer-Overlay fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const createTentacles = async () => {
    if (pendingPoints.length < 2) {
      setError('Bitte mindestens 2 Zielpunkte auf der Karte markieren.');
      return;
    }
    const safeIdx = Math.min(tentaclesWinnerIdx, pendingPoints.length - 1);
    setBusy(true);
    setError(null);
    try {
      const built = buildTentaclesOverlayCollection(
        geometry,
        pendingPoints,
        safeIdx,
        session.region,
        tentaclesRadiusKm
      );
      await onAddOverlay({
        type: 'voronoi',
        label: built.label,
        source: 'manual',
        geoJsonString: JSON.stringify(built.feature),
        style: { color: '#7c3aed', hatch: true, opacity: 0.32 },
      });
      onSetPickMode('none', true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voronoi-Overlay fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const createManualPolygon = async () => {
    if (pendingPoints.length < 3) {
      setError('Mindestens 3 Punkte für ein Polygon auf der Karte anklicken.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const poly = buildPolygonOverlayFeature(pendingPoints);
      await onAddOverlay({
        type: 'manual_polygon',
        label: `Manueller Ausschluss (${pendingPoints.length} Eckpunkte)`,
        source: 'manual',
        geoJsonString: JSON.stringify(poly),
        style: { color: '#e63946', hatch: true, opacity: 0.36 },
      });
      onSetPickMode('none', true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Polygon konnte nicht erstellt werden.');
    } finally {
      setBusy(false);
    }
  };

  const createPin = async () => {
    const pt = pendingPoints[0] || session.region.center;
    setBusy(true);
    setError(null);
    try {
      const feat = buildPinOverlayFeature(pt, pinLabel.trim() || 'Hinweis');
      await onAddOverlay({
        type: 'clue_pin',
        label: pinLabel.trim() || 'Hinweis-Pin',
        source: 'manual',
        geoJsonString: JSON.stringify(feat),
        style: { color: '#1b998b', hatch: false, opacity: 0.9 },
      });
      onSetPickMode('none', true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pin konnte nicht erstellt werden.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel-body">
      <div className="stat-strip">
        <div className="stat-tile">
          <div className="stat-label">Gesamtfläche</div>
          <div className="stat-value">{metrics.totalRegionKm2.toLocaleString('de-DE')} km²</div>
        </div>
        <div className="stat-tile">
          <div className="stat-label">Noch möglich</div>
          <div className="stat-value" style={{ color: 'var(--brand-emerald)' }}>
            {metrics.remainingAreaKm2.toLocaleString('de-DE')} km²
          </div>
        </div>
        <div className="stat-tile">
          <div className="stat-label">Eliminiert</div>
          <div className="stat-value" style={{ color: 'var(--brand-coral)' }}>
            {metrics.eliminatedPercent} %
          </div>
        </div>
      </div>

      {error && (
        <div className="alert-banner" role="alert">
          {error}
        </div>
      )}

      <div className="section-box">
        <div className="section-title" style={{ justifyContent: 'space-between' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Layers size={16} />
            <span>Spielfeld-Overlay ({session.settings.overlayMode === 'auto' ? 'Auto + Manuell' : 'Manuell'})</span>
          </span>
          {pickMode !== 'none' && (
            <span className="role-badge hider mono">Kartenklick aktiv</span>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {(
            [
              ['radar', 'Radar'],
              ['thermometer', 'Thermometer'],
              ['tentacles', 'Tentacles / Voronoi'],
              ['polygon', 'Polygon'],
              ['pin', 'Hinweis-Pin'],
            ] as const
          ).map(([key, title]) => (
            <button
              key={key}
              type="button"
              className={`btn btn-sm ${tool === key ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setTool(key);
                onSetPickMode(
                  key === 'radar'
                    ? 'circle_center'
                    : key === 'pin'
                      ? 'clue_pin'
                      : 'polygon_point',
                  true
                );
              }}
            >
              {title}
            </button>
          ))}
        </div>

        {tool === 'radar' && (
          <div className="field-grid">
            <div className="field">
              <label htmlFor="ov-radar-r">Radius (km)</label>
              <select
                id="ov-radar-r"
                className="select"
                value={radarRadiusKm}
                onChange={(e) => setRadarRadiusKm(Number(e.target.value))}
              >
                {scaled.radarRadiiKm.map((r) => (
                  <option key={r} value={r}>
                    {r} km
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ov-radar-hit">Antwort</label>
              <select
                id="ov-radar-hit"
                className="select"
                value={radarHit ? 'yes' : 'no'}
                onChange={(e) => setRadarHit(e.target.value === 'yes')}
              >
                <option value="no">NEIN — Kreis ausschließen</option>
                <option value="yes">JA — Außenbereich ausschließen</option>
              </select>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1', flexDirection: 'row', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onSetPickMode('circle_center', true)}
              >
                <Crosshair size={14} />
                <span>
                  {pendingPoints[0]
                    ? `Punkt: ${pendingPoints[0].lat.toFixed(4)}, ${pendingPoints[0].lng.toFixed(4)}`
                    : 'Zentrum auf Karte wählen (Standard: Start)'}
                </span>
              </button>
              <button type="button" className="btn btn-coral btn-sm" disabled={busy} onClick={createRadar}>
                <Plus size={14} />
                <span>Radar einzeichnen</span>
              </button>
            </div>
          </div>
        )}

        {tool === 'thermometer' && (
          <div className="field-grid">
            <div className="field">
              <label htmlFor="ov-thermo-res">Ergebnis am 2. Punkt</label>
              <select
                id="ov-thermo-res"
                className="select"
                value={thermoResult}
                onChange={(e) => setThermoResult(e.target.value as 'warmer' | 'colder')}
              >
                <option value="warmer">Wärmer (näher an Punkt 2)</option>
                <option value="colder">Kälter (näher an Punkt 1)</option>
              </select>
            </div>
            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onSetPickMode('polygon_point', true)}
              >
                <Crosshair size={14} />
                <span>2 Punkte auf Karte wählen ({pendingPoints.length}/2)</span>
              </button>
            </div>
            <button
              type="button"
              className="btn btn-coral btn-sm"
              disabled={busy || pendingPoints.length < 2}
              onClick={createThermometer}
            >
              Mittelsenkrechte einzeichnen
            </button>
          </div>
        )}

        {tool === 'tentacles' && (
          <div className="field-grid">
            <div className="field">
              <label htmlFor="ov-tent-r">Umkreis (km)</label>
              <input
                id="ov-tent-r"
                type="number"
                min={0.5}
                max={100}
                step="0.5"
                className="input mono"
                value={tentaclesRadiusKm}
                onChange={(e) => setTentaclesRadiusKm(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="ov-tent-win">Nächster Punkt (1..N)</label>
              <input
                id="ov-tent-win"
                type="number"
                min={1}
                max={Math.max(1, pendingPoints.length)}
                className="input mono"
                value={tentaclesWinnerIdx + 1}
                onChange={(e) => setTentaclesWinnerIdx(Math.max(0, Number(e.target.value) - 1))}
              />
            </div>
            <div className="field" style={{ gridColumn: '1 / -1', flexDirection: 'row', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onSetPickMode('polygon_point', true)}
              >
                <Crosshair size={14} />
                <span>Ziele markieren ({pendingPoints.length} Punkte)</span>
              </button>
              <button
                type="button"
                className="btn btn-coral btn-sm"
                disabled={busy || pendingPoints.length < 2}
                onClick={createTentacles}
              >
                Voronoi-Ausschluss berechnen
              </button>
            </div>
          </div>
        )}

        {tool === 'polygon' && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onSetPickMode('polygon_point', true)}
            >
              <Crosshair size={14} />
              <span>Eckpunkte klicken ({pendingPoints.length})</span>
            </button>
            <button
              type="button"
              className="btn btn-coral btn-sm"
              disabled={busy || pendingPoints.length < 3}
              onClick={createManualPolygon}
            >
              Polygon ausschließen
            </button>
          </div>
        )}

        {tool === 'pin' && (
          <div className="field-grid">
            <div className="field">
              <label htmlFor="ov-pin-label">Hinweistext</label>
              <input
                id="ov-pin-label"
                className="input"
                value={pinLabel}
                onChange={(e) => setPinLabel(e.target.value)}
              />
            </div>
            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-emerald btn-sm"
                disabled={busy}
                onClick={createPin}
              >
                <MapPin size={14} />
                <span>Pin setzen {pendingPoints[0] ? '(gewählter Punkt)' : '(Kartenmitte)'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="section-box">
        <div className="section-title">
          <span>Aktive Kartenoverlays ({session.overlays.length})</span>
        </div>
        {session.overlays.length === 0 ? (
          <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            Noch keine Ausschlusszonen oder Hinweise eingezeichnet.
          </span>
        ) : (
          session.overlays.map((ov) => (
            <div key={ov.id} className="player-row">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <strong style={{ fontSize: '0.86rem' }}>{ov.label}</strong>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {ov.source === 'auto' ? 'Automatisch durch Frage' : 'Manuell'} · Typ: {ov.type}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onToggleOverlay(ov.id, !ov.visible)}
                  title={ov.visible ? 'Ausblenden' : 'Einblenden'}
                >
                  {ov.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onDeleteOverlay(ov.id)}
                  title="Overlay löschen"
                >
                  <Trash2 size={14} color="#e63946" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
