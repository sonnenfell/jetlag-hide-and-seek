import { useEffect, useMemo, useState } from 'react';
import {
  Compass,
  Layers,
  MapPin,
  Puzzle,
  ShieldCheck,
  Sparkles,
  TrainFront,
  Users,
} from 'lucide-react';
import { createDefaultPluginKernel } from './core/plugins/builtins';
import { TurfGeometryAdapter } from './core/adapters/geometry/TurfGeometryAdapter';
import { RestSseSessionAdapter } from './core/adapters/storage/RestSseSessionAdapter';
import { adapterRegistry } from './core/adapters/registry';
import type { GameSession, PlayerRole, SessionRegion, SessionSettings } from './core/types/game';
import type { SessionJoinCredentials } from './core/adapters/types';
import { HeaderBar } from './components/HeaderBar';
import { LobbyPanel } from './components/LobbyPanel';
import { buildRegionFromPreset, scaleRegionParameters } from './core/game/regionScaler';

type DrawerTab = 'lobby' | 'overlays' | 'questions' | 'deck' | 'transit' | 'plugins';

const STORAGE_KEY = 'jetlag_active_credentials_v1';

export function App() {
  const kernel = useMemo(() => createDefaultPluginKernel(), []);
  const sessionRepo = useMemo(() => {
    const adapter = new RestSseSessionAdapter();
    adapterRegistry
      .registerGeometry(new TurfGeometryAdapter())
      .registerSessionRepository(adapter);
    return adapter;
  }, []);

  const initialJoinCode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('join')?.toUpperCase() || '';
  }, []);

  const [credentials, setCredentials] = useState<SessionJoinCredentials | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as SessionJoinCredentials) : null;
    } catch {
      return null;
    }
  });
  const [session, setSession] = useState<GameSession | null>(null);
  const [activeTab, setActiveTab] = useState<DrawerTab>('lobby');
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    sessionRepo
      .listPlugins()
      .then((stored) => {
        if (!active) return;
        for (const item of stored) {
          try {
            kernel.register(item.manifest);
          } catch {
            // Invalid external manifest ignored safely
          }
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [kernel, sessionRepo]);

  useEffect(() => {
    if (!credentials) {
      setSession(null);
      return;
    }
    const unsub = sessionRepo.subscribeSession(
      credentials.sessionId,
      credentials.playerToken,
      (nextSession) => {
        setSyncError(null);
        setSession(nextSession);
      },
      (err) => setSyncError(err.message)
    );
    return unsub;
  }, [credentials, sessionRepo]);

  const persistCredentials = (next: SessionJoinCredentials | null) => {
    setCredentials(next);
    if (next) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  };

  const handleCreateSession = async (payload: {
    name: string;
    hostName: string;
    rulesetId: string;
    activePatchIds: string[];
    activePluginIds: string[];
    region: SessionRegion;
    settings: SessionSettings;
  }) => {
    const res = await sessionRepo.createSession(payload);
    persistCredentials(res.credentials);
    setSession(res.session);
  };

  const handleJoinSession = async (payload: {
    joinCode: string;
    displayName: string;
    role: PlayerRole;
  }) => {
    const res = await sessionRepo.joinSession(payload);
    persistCredentials(res.credentials);
    setSession(res.session);
  };

  const handleUpdateSession = async (
    patch: Partial<Pick<GameSession, 'name' | 'rulesetId' | 'activePatchIds' | 'region' | 'settings'>>
  ) => {
    if (!credentials || !session) return;
    const updated = await sessionRepo.updateSession(session.id, credentials.playerToken, patch);
    setSession(updated);
  };

  const handleUpdatePlayerState = async (update: { role?: PlayerRole; ready?: boolean }) => {
    if (!credentials || !session) return;
    const updated = await sessionRepo.updatePlayerState(session.id, credentials.playerToken, update);
    setSession(updated);
  };

  const handleTransitionStatus = async (nextStatus: GameSession['status']) => {
    if (!credentials || !session) return;
    const updated = await sessionRepo.transitionStatus(
      session.id,
      credentials.playerToken,
      nextStatus
    );
    setSession(updated);
  };

  const defaultRegion = useMemo(() => {
    const first = kernel.listRegions()[0];
    return first ? buildRegionFromPreset(first) : null;
  }, [kernel]);

  const previewRegion = session?.region || defaultRegion;
  const previewScaled = previewRegion ? scaleRegionParameters(previewRegion.radiusKm) : null;
  const currentPlayer =
    session?.players.find((p) => p.id === credentials?.playerId) || null;
  const activeRuleset = kernel
    .listRulesets()
    .find((r) => r.id === (session?.rulesetId ?? 'classic'));

  return (
    <div className="app-shell">
      <HeaderBar
        session={session}
        currentPlayer={currentPlayer}
        rulesetName={activeRuleset?.name ?? 'Hide & Seek Classic'}
      />

      <main className="workspace-grid">
        <section className="panel-card briefing-stage" aria-label="Spielfeld & Regions-Briefing">
          <div className="panel-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Compass size={18} color="#0f2942" />
              <strong>Spielfeld-Briefing & Skalenübersicht</strong>
            </div>
            {previewRegion && (
              <span className="mono" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {previewRegion.center.lat.toFixed(4)}, {previewRegion.center.lng.toFixed(4)} · R={previewRegion.radiusKm} km
              </span>
            )}
          </div>

          <div className="briefing-map-box">
            <div className="compass-grid" />

            <div className="briefing-telemetry">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <div>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--brand-coral)', textTransform: 'uppercase' }}>
                    Aktive Einsatzregion
                  </span>
                  <h2 style={{ fontSize: '1.3rem', marginTop: 2 }}>
                    {previewRegion?.name ?? 'Region wählen'}
                  </h2>
                </div>
                {previewScaled && (
                  <span className="status-pill lobby">
                    {previewScaled.scaleTier === 'small'
                      ? 'Stadt-Skala'
                      : previewScaled.scaleTier === 'medium'
                        ? 'Regional-Skala'
                        : 'Landes-Skala'}
                  </span>
                )}
              </div>

              {previewRegion && previewScaled && (
                <div className="stat-strip" style={{ marginTop: 14 }}>
                  <div className="stat-tile">
                    <div className="stat-label">Startpunkt-Vorschlag</div>
                    <div className="stat-value" style={{ fontSize: '0.9rem' }}>
                      {previewRegion.suggestedStart.name}
                    </div>
                  </div>
                  <div className="stat-tile">
                    <div className="stat-label">Versteckzeit</div>
                    <div className="stat-value">
                      {session?.settings.hidingTimeMinutes ?? previewScaled.hidingTimeMinutes} Min.
                    </div>
                  </div>
                  <div className="stat-tile">
                    <div className="stat-label">Endspiel-Radius</div>
                    <div className="stat-value">
                      {session?.settings.endgameRadiusMeters ?? previewScaled.endgameRadiusMeters} m
                    </div>
                  </div>
                  <div className="stat-tile">
                    <div className="stat-label">Tentacles-Radius</div>
                    <div className="stat-value">{previewScaled.tentaclesRadiusKm} km</div>
                  </div>
                </div>
              )}
            </div>

            <div className="briefing-telemetry">
              <div className="section-title" style={{ marginBottom: 6 }}>
                <MapPin size={16} />
                <span>Startpunkt & Radar-Staffelung</span>
              </div>
              <p style={{ margin: '0 0 10px', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                {previewRegion?.suggestedStart.reason}
              </p>
              {previewScaled && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {previewScaled.radarRadiiKm.map((r) => (
                    <span key={r} className="role-badge spectator mono">
                      Radar {r} km
                    </span>
                  ))}
                  {previewScaled.thermometerDistancesKm.map((d) => (
                    <span key={d} className="role-badge hider mono">
                      Thermometer {d} km
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="panel-card" aria-label="Einsatzsteuerung">
          <nav className="drawer-tabs" aria-label="Module">
            <button
              type="button"
              className={`tab-btn ${activeTab === 'lobby' ? 'active' : ''}`}
              onClick={() => setActiveTab('lobby')}
            >
              <Users size={15} />
              <span>Lobby & Setup</span>
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'overlays' ? 'active' : ''}`}
              onClick={() => setActiveTab('overlays')}
            >
              <Layers size={15} />
              <span>Karte & Overlays</span>
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'questions' ? 'active' : ''}`}
              onClick={() => setActiveTab('questions')}
            >
              <ShieldCheck size={15} />
              <span>Fragen & Fotos</span>
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'deck' ? 'active' : ''}`}
              onClick={() => setActiveTab('deck')}
            >
              <Sparkles size={15} />
              <span>Deck & Draft</span>
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'transit' ? 'active' : ''}`}
              onClick={() => setActiveTab('transit')}
            >
              <TrainFront size={15} />
              <span>Fahrplan</span>
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'plugins' ? 'active' : ''}`}
              onClick={() => setActiveTab('plugins')}
            >
              <Puzzle size={15} />
              <span>Plugins</span>
            </button>
          </nav>

          {syncError && (
            <div className="alert-banner" style={{ margin: '12px 18px 0' }} role="alert">
              {syncError}
            </div>
          )}

          {activeTab === 'lobby' ? (
            <LobbyPanel
              kernel={kernel}
              session={session}
              currentPlayerId={credentials?.playerId ?? null}
              initialJoinCode={initialJoinCode}
              draftName=""
              onCreateSession={handleCreateSession}
              onJoinSession={handleJoinSession}
              onUpdateSession={handleUpdateSession}
              onUpdatePlayerState={handleUpdatePlayerState}
              onTransitionStatus={handleTransitionStatus}
              onLeaveSession={() => {
                persistCredentials(null);
                setSession(null);
              }}
            />
          ) : (
            <div className="panel-body">
              <div className="info-banner">
                <strong>Nächster Ausbauschritt:</strong> Dieses Modul wird in den folgenden Meilensteinen (Dual-Map + Wetter, Kartendeck + Draft + Vorab-Fotos, Live-Fahrplan + Isochrone, User Plugin Studio) freigeschaltet.
              </div>
              <div className="section-box">
                <div className="section-title">
                  <Puzzle size={16} />
                  <span>Bereits geladene Core-Plugins im Kernel ({kernel.listManifests().length})</span>
                </div>
                {kernel.listManifests().map((manifest) => (
                  <div key={manifest.id} className="player-row">
                    <div>
                      <strong>{manifest.name}</strong>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {manifest.description}
                      </div>
                    </div>
                    <span className="role-badge spectator mono">v{manifest.version}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default App;
