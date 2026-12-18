import { useEffect, useMemo, useState } from 'react';
import { Layers, Puzzle, ShieldCheck, Sparkles, TrainFront, Users } from 'lucide-react';
import { createDefaultPluginKernel } from './core/plugins/builtins';
import { TurfGeometryAdapter } from './core/adapters/geometry/TurfGeometryAdapter';
import { RestSseSessionAdapter } from './core/adapters/storage/RestSseSessionAdapter';
import { adapterRegistry } from './core/adapters/registry';
import type {
  GameSession,
  LatLng,
  PlayerRole,
  SessionRegion,
  SessionSettings,
} from './core/types/game';
import type { MapProviderRenderProps, SessionJoinCredentials } from './core/adapters/types';
import { HeaderBar } from './components/HeaderBar';
import { LobbyPanel } from './components/LobbyPanel';
import { MapStage } from './components/MapStage';
import { OverlaysPanel } from './components/OverlaysPanel';
import { buildRegionFromPreset } from './core/game/regionScaler';

type DrawerTab = 'lobby' | 'overlays' | 'questions' | 'deck' | 'transit' | 'plugins';

const STORAGE_KEY = 'jetlag_active_credentials_v1';

export function App() {
  const kernel = useMemo(() => createDefaultPluginKernel(), []);
  const geometry = useMemo(() => new TurfGeometryAdapter(), []);
  const sessionRepo = useMemo(() => {
    const adapter = new RestSseSessionAdapter();
    adapterRegistry.registerGeometry(geometry).registerSessionRepository(adapter);
    return adapter;
  }, [geometry]);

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
  const [pickMode, setPickMode] = useState<MapProviderRenderProps['interactivePickMode']>('none');
  const [pendingPoints, setPendingPoints] = useState<LatLng[]>([]);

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

  const handleSetPickMode = (
    mode: MapProviderRenderProps['interactivePickMode'],
    clearPoints = true
  ) => {
    setPickMode(mode);
    if (clearPoints) setPendingPoints([]);
  };

  const handleMapClick = (pt: LatLng) => {
    if (pickMode === 'none') return;
    if (pickMode === 'circle_center' || pickMode === 'clue_pin' || pickMode === 'start_point' || pickMode === 'transit_point') {
      setPendingPoints([pt]);
      return;
    }
    setPendingPoints((prev) => [...prev, pt]);
  };

  const handleAddOverlay = async (input: {
    type: string;
    label: string;
    source: 'auto' | 'manual';
    questionId?: string;
    geoJsonString: string;
    style: { color: string; hatch?: boolean; opacity?: number };
  }) => {
    if (!credentials || !session) return;
    await sessionRepo.addOverlay(session.id, credentials.playerToken, input);
  };

  const handleToggleOverlay = async (overlayId: string, visible: boolean) => {
    if (!credentials || !session) return;
    await sessionRepo.updateOverlay(session.id, credentials.playerToken, overlayId, { visible });
  };

  const handleDeleteOverlay = async (overlayId: string) => {
    if (!credentials || !session) return;
    await sessionRepo.deleteOverlay(session.id, credentials.playerToken, overlayId);
  };

  const defaultRegion = useMemo(() => {
    const first = kernel.listRegions()[0];
    return first ? buildRegionFromPreset(first) : null;
  }, [kernel]);

  const activeRegion = session?.region || defaultRegion!;
  const currentPlayer = session?.players.find((p) => p.id === credentials?.playerId) || null;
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
        <MapStage
          region={activeRegion}
          overlays={session?.overlays ?? []}
          geometry={geometry}
          pluginLayers={kernel.listMapLayers(session?.activePluginIds)}
          interactivePickMode={pickMode}
          pendingPoints={pendingPoints}
          onMapClick={handleMapClick}
          onCancelPick={() => handleSetPickMode('none', true)}
        />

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

          {activeTab === 'lobby' && (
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
          )}

          {activeTab === 'overlays' && (
            <OverlaysPanel
              session={session}
              geometry={geometry}
              pendingPoints={pendingPoints}
              pickMode={pickMode}
              onSetPickMode={handleSetPickMode}
              onAddOverlay={handleAddOverlay}
              onToggleOverlay={handleToggleOverlay}
              onDeleteOverlay={handleDeleteOverlay}
            />
          )}

          {activeTab !== 'lobby' && activeTab !== 'overlays' && (
            <div className="panel-body">
              <div className="info-banner">
                <strong>Nächster Meilenstein:</strong> Kartendeck + Draft-Modus + Vorbereitete Fotos (v0.3.0) sowie Live-Fahrplan + Isochrone + Plugin-Studio (v0.4.0) werden als Nächstes aktiviert.
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default App;
