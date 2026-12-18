import { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Layers,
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
import type {
  CardInstance,
  GameSession,
  LatLng,
  PlayerRole,
  SessionRegion,
  SessionSettings,
} from './core/types/game';
import type { PluginManifest } from './core/plugins/schema';
import type { MapProviderRenderProps, SessionJoinCredentials } from './core/adapters/types';
import { HeaderBar } from './components/HeaderBar';
import { LobbyPanel } from './components/LobbyPanel';
import { MapStage } from './components/MapStage';
import { OverlaysPanel } from './components/OverlaysPanel';
import { QuestionsPanel } from './components/QuestionsPanel';
import { PreparedPhotosPanel } from './components/PreparedPhotosPanel';
import { DeckHandPanel } from './components/DeckHandPanel';
import { TransitPanel } from './components/TransitPanel';
import { PluginStudioPanel } from './components/PluginStudioPanel';
import { buildRegionFromPreset } from './core/game/regionScaler';

type DrawerTab = 'lobby' | 'overlays' | 'questions' | 'photos' | 'deck' | 'transit' | 'plugins';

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
  const [pluginVersion, setPluginVersion] = useState(0);

  useEffect(() => {
    let active = true;
    sessionRepo
      .listPlugins()
      .then((stored) => {
        if (!active) return;
        let changed = false;
        for (const item of stored) {
          try {
            kernel.register(item.manifest);
            changed = true;
          } catch {
            // Invalid external manifest ignored safely
          }
        }
        if (changed) setPluginVersion((v) => v + 1);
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
    patch: Partial<
      Pick<
        GameSession,
        'name' | 'rulesetId' | 'activePatchIds' | 'activePluginIds' | 'region' | 'settings'
      >
    >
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
    if (
      pickMode === 'circle_center' ||
      pickMode === 'clue_pin' ||
      pickMode === 'start_point' ||
      pickMode === 'transit_point'
    ) {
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

  const handleSavePlugin = async (manifest: PluginManifest) => {
    kernel.register(manifest);
    setPluginVersion((v) => v + 1);
    await sessionRepo.savePlugin(manifest, credentials?.playerToken, manifest.author);
    if (session && credentials && session.hostId === credentials.playerId) {
      if (!session.activePluginIds.includes(manifest.id)) {
        await handleUpdateSession({
          activePluginIds: [...session.activePluginIds, manifest.id],
        });
      }
    }
  };

  const handleToggleRoomPlugin = async (pluginId: string) => {
    if (!session || !credentials || session.hostId !== credentials.playerId) return;
    const nextIds = session.activePluginIds.includes(pluginId)
      ? session.activePluginIds.filter((id) => id !== pluginId)
      : [...session.activePluginIds, pluginId];
    await handleUpdateSession({ activePluginIds: nextIds });
  };

  const defaultRegion = useMemo(() => {
    const first = kernel.listRegions()[0];
    return first ? buildRegionFromPreset(first) : null;
  }, [kernel, pluginVersion]);

  const activeRegion = session?.region || defaultRegion!;
  const currentPlayer = session?.players.find((p) => p.id === credentials?.playerId) || null;
  const activeRuleset = useMemo(
    () => kernel.listRulesets().find((r) => r.id === (session?.rulesetId ?? 'classic')),
    [kernel, session?.rulesetId, pluginVersion]
  );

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
              <span>Lobby</span>
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'overlays' ? 'active' : ''}`}
              onClick={() => setActiveTab('overlays')}
            >
              <Layers size={15} />
              <span>Overlays</span>
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'questions' ? 'active' : ''}`}
              onClick={() => setActiveTab('questions')}
            >
              <ShieldCheck size={15} />
              <span>Fragen</span>
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === 'photos' ? 'active' : ''}`}
              onClick={() => setActiveTab('photos')}
            >
              <Camera size={15} />
              <span>Vorab-Fotos</span>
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
              key={`lobby-${pluginVersion}`}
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

          {activeTab === 'questions' && (
            <QuestionsPanel
              key={`questions-${pluginVersion}`}
              kernel={kernel}
              geometry={geometry}
              session={session}
              currentPlayerId={credentials?.playerId ?? null}
              pendingPoints={pendingPoints}
              onSetPickMode={handleSetPickMode}
              onAskQuestion={async (input) => {
                if (!credentials || !session) return;
                await sessionRepo.askQuestion(session.id, credentials.playerToken, input);
              }}
              onAnswerQuestion={async (qid, input) => {
                if (!credentials || !session) return;
                await sessionRepo.answerQuestion(session.id, credentials.playerToken, qid, input);
              }}
              onVetoQuestion={async (qid, fallbackPool: CardInstance[]) => {
                if (!credentials || !session) return;
                await sessionRepo.vetoQuestion(session.id, credentials.playerToken, qid, fallbackPool);
              }}
              onRandomizeQuestion={async (qid, nextPrompt) => {
                if (!credentials || !session) return;
                await sessionRepo.randomizeQuestion(session.id, credentials.playerToken, qid, nextPrompt);
              }}
              onAddManualOverlay={handleAddOverlay}
            />
          )}

          {activeTab === 'photos' && (
            <PreparedPhotosPanel
              session={session}
              onAddPreparedPhoto={async (input) => {
                if (!credentials || !session) return;
                await sessionRepo.addPreparedPhoto(session.id, credentials.playerToken, input);
              }}
              onDeletePreparedPhoto={async (pid) => {
                if (!credentials || !session) return;
                await sessionRepo.deletePreparedPhoto(session.id, credentials.playerToken, pid);
              }}
            />
          )}

          {activeTab === 'deck' && (
            <DeckHandPanel
              key={`deck-${pluginVersion}`}
              kernel={kernel}
              session={session}
              currentPlayerId={credentials?.playerId ?? null}
              onSubmitDraft={async (cards, submitted) => {
                if (!credentials || !session) return;
                await sessionRepo.submitDeckDraft(session.id, credentials.playerToken, cards, submitted);
              }}
              onDrawCards={async (count, keepCount, fallbackPool) => {
                if (!credentials || !session) return;
                await sessionRepo.drawCards(
                  session.id,
                  credentials.playerToken,
                  count,
                  keepCount,
                  fallbackPool
                );
              }}
              onKeepPending={async (instanceIds) => {
                if (!credentials || !session) return;
                await sessionRepo.keepPendingCards(session.id, credentials.playerToken, instanceIds);
              }}
              onPlayCard={async (input) => {
                if (!credentials || !session) return;
                await sessionRepo.playCard(session.id, credentials.playerToken, input);
              }}
              onDiscardCards={async (instanceIds) => {
                if (!credentials || !session) return;
                await sessionRepo.discardCards(session.id, credentials.playerToken, instanceIds);
              }}
            />
          )}

          {activeTab === 'transit' && (
            <TransitPanel
              session={session}
              activeRegion={activeRegion}
              pendingPoints={pendingPoints}
              onSetPickMode={handleSetPickMode}
              onAddReachabilityOverlay={handleAddOverlay}
            />
          )}

          {activeTab === 'plugins' && (
            <PluginStudioPanel
              key={`plugins-${pluginVersion}`}
              kernel={kernel}
              session={session}
              currentPlayerId={credentials?.playerId ?? null}
              onSavePlugin={handleSavePlugin}
              onToggleRoomPlugin={handleToggleRoomPlugin}
            />
          )}
        </section>
      </main>
    </div>
  );
}

export default App;
