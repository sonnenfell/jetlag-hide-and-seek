import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Crown,
  Play,
  Plus,
  Search,
  Sliders,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  GameSession,
  LatLng,
  OverlayMode,
  PlayerRole,
  SessionRegion,
  SessionSettings,
} from '../core/types/game';
import type { PatchDefinition, RegionPreset, RulesetDefinition } from '../core/plugins/schema';
import {
  buildCustomRegion,
  buildRegionFromPreset,
  scaleRegionParameters,
} from '../core/game/regionScaler';
import type { PluginKernel } from '../core/plugins/kernel';
import { GeocodingClientAdapter } from '../core/adapters/geocoding/GeocodingClientAdapter';

interface LobbyPanelProps {
  kernel: PluginKernel;
  session: GameSession | null;
  currentPlayerId: string | null;
  initialJoinCode?: string;
  draftName: string;
  onCreateSession: (payload: {
    name: string;
    hostName: string;
    rulesetId: string;
    activePatchIds: string[];
    activePluginIds: string[];
    region: SessionRegion;
    settings: SessionSettings;
  }) => Promise<void>;
  onJoinSession: (payload: {
    joinCode: string;
    displayName: string;
    role: PlayerRole;
  }) => Promise<void>;
  onUpdateSession: (
    patch: Partial<Pick<GameSession, 'name' | 'rulesetId' | 'activePatchIds' | 'region' | 'settings'>>
  ) => Promise<void>;
  onUpdatePlayerState: (update: { role?: PlayerRole; ready?: boolean }) => Promise<void>;
  onTransitionStatus: (nextStatus: GameSession['status']) => Promise<void>;
  onLeaveSession: () => void;
}

export function LobbyPanel({
  kernel,
  session,
  currentPlayerId,
  initialJoinCode = '',
  onCreateSession,
  onJoinSession,
  onUpdateSession,
  onUpdatePlayerState,
  onTransitionStatus,
  onLeaveSession,
}: LobbyPanelProps) {
  const rulesets: RulesetDefinition[] = kernel.listRulesets();
  const patches: PatchDefinition[] = kernel.listPatches();
  const regions: RegionPreset[] = kernel.listRegions();
  const geocoding = useMemo(() => new GeocodingClientAdapter(), []);

  const [mode, setMode] = useState<'create' | 'join'>(initialJoinCode ? 'join' : 'create');
  const [hostName, setHostName] = useState('Spieler 1');
  const [roomName, setRoomName] = useState('Berlin Express-Jagd');
  const [selectedRegionId, setSelectedRegionId] = useState<string>(regions[0]?.id ?? 'berlin');
  const [customCenterLat, setCustomCenterLat] = useState(52.52);
  const [customCenterLng, setCustomCenterLng] = useState(13.405);
  const [customRadiusKm, setCustomRadiusKm] = useState(22);
  const [customRegionName, setCustomRegionName] = useState('Eigene Region');
  const [customSuggestedStart, setCustomSuggestedStart] = useState<{
    name: string;
    position: LatLng;
    reason: string;
  } | null>(null);
  const [customGeoBusy, setCustomGeoBusy] = useState(false);

  const [selectedRulesetId, setSelectedRulesetId] = useState<string>(rulesets[0]?.id ?? 'classic');
  const [selectedPatchIds, setSelectedPatchIds] = useState<string[]>(['patch.auto_overlay_clues']);
  const [overlayMode, setOverlayMode] = useState<OverlayMode>('auto');
  const [allowReachability, setAllowReachability] = useState(true);
  const [draftEnabled, setDraftEnabled] = useState(false);
  const [maxDeckPower, setMaxDeckPower] = useState(45);

  const [joinCode, setJoinCode] = useState(initialJoinCode.toUpperCase());
  const [joinName, setJoinName] = useState('Sucher 1');
  const [joinRole, setJoinRole] = useState<PlayerRole>('seeker');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentPreset = regions.find((r) => r.id === selectedRegionId);
  const effectiveRadius =
    selectedRegionId === 'custom' ? customRadiusKm : (currentPreset?.radiusKm ?? 22);
  const resolved = kernel.resolveGameConfiguration({
    rulesetId: selectedRulesetId,
    activePatchIds: selectedPatchIds,
    regionRadiusKm: effectiveRadius,
    baseSettings: {
      overlayMode,
      allowTransitReachability: allowReachability,
      draftMode: {
        enabled: draftEnabled,
        maxDeckPower,
        minCards: 10,
        maxCards: 24,
      },
    },
  });
  const scaled = scaleRegionParameters(effectiveRadius);

  const togglePatch = (patchId: string) => {
    setSelectedPatchIds((prev) =>
      prev.includes(patchId) ? prev.filter((id) => id !== patchId) : [...prev, patchId]
    );
  };

  const handleLookupCustomRegion = async () => {
    if (!customRegionName.trim()) return;
    setCustomGeoBusy(true);
    setError(null);
    try {
      const results = await geocoding.searchPlaces(customRegionName, 'osm');
      const target = results[0];
      if (!target) {
        setError('Keine passende Region gefunden.');
        return;
      }
      setCustomCenterLat(Number(target.position.lat.toFixed(5)));
      setCustomCenterLng(Number(target.position.lng.toFixed(5)));
      setCustomRegionName(target.name);
      const start = await geocoding.suggestStartPoint(target.position, customRadiusKm);
      if (start) {
        setCustomSuggestedStart({
          name: start.name,
          position: start.position,
          reason: start.displayName,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Regionssuche fehlgeschlagen.');
    } finally {
      setCustomGeoBusy(false);
    }
  };

  const handleSuggestCustomStart = async () => {
    setCustomGeoBusy(true);
    setError(null);
    try {
      const start = await geocoding.suggestStartPoint(
        { lat: customCenterLat, lng: customCenterLng },
        customRadiusKm
      );
      if (start) {
        setCustomSuggestedStart({
          name: start.name,
          position: start.position,
          reason: start.displayName,
        });
      }
    } finally {
      setCustomGeoBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const region: SessionRegion =
        selectedRegionId === 'custom' || !currentPreset
          ? buildCustomRegion(
              customRegionName,
              { lat: customCenterLat, lng: customCenterLng },
              customRadiusKm,
              customSuggestedStart ?? undefined
            )
          : buildRegionFromPreset(currentPreset);

      await onCreateSession({
        name: roomName.trim() || `${region.name} Jagd`,
        hostName: hostName.trim() || 'Host',
        rulesetId: selectedRulesetId,
        activePatchIds: selectedPatchIds,
        activePluginIds: kernel.listManifests().map((m) => m.id),
        region,
        settings: resolved.recommendedSettings,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Raum konnte nicht erstellt werden.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onJoinSession({
        joinCode: joinCode.trim().toUpperCase(),
        displayName: joinName.trim() || 'Mitspieler',
        role: joinRole,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Beitritt fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  if (session) {
    const isHost = session.hostId === currentPlayerId;
    const me = session.players.find((p) => p.id === currentPlayerId);
    const activeConfig = kernel.resolveGameConfiguration({
      rulesetId: session.rulesetId,
      activePatchIds: session.activePatchIds,
      activePluginIds: session.activePluginIds,
      regionRadiusKm: session.region.radiusKm,
      baseSettings: session.settings,
    });
    const sessionScaled = scaleRegionParameters(session.region.radiusKm);

    const toggleSessionPatch = async (patchId: string) => {
      if (!isHost) return;
      const nextPatchIds = session.activePatchIds.includes(patchId)
        ? session.activePatchIds.filter((id) => id !== patchId)
        : [...session.activePatchIds, patchId];
      const nextResolved = kernel.resolveGameConfiguration({
        rulesetId: session.rulesetId,
        activePatchIds: nextPatchIds,
        activePluginIds: session.activePluginIds,
        regionRadiusKm: session.region.radiusKm,
        baseSettings: session.settings,
      });
      await onUpdateSession({
        activePatchIds: nextPatchIds,
        settings: nextResolved.recommendedSettings,
      });
    };

    const switchSessionRegion = async (regionId: string) => {
      if (!isHost) return;
      const preset = regions.find((r) => r.id === regionId);
      if (!preset) return;
      const nextRegion = buildRegionFromPreset(preset);
      const nextResolved = kernel.resolveGameConfiguration({
        rulesetId: session.rulesetId,
        activePatchIds: session.activePatchIds,
        activePluginIds: session.activePluginIds,
        regionRadiusKm: nextRegion.radiusKm,
        baseSettings: session.settings,
      });
      await onUpdateSession({
        region: nextRegion,
        settings: nextResolved.recommendedSettings,
      });
    };

    return (
      <div className="panel-body">
        {error && (
          <div className="alert-banner" role="alert">
            {error}
          </div>
        )}

        <div className="section-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div className="section-title">
              <Users size={16} />
              <span>Spieler im Raum ({session.players.length})</span>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onLeaveSession}>
              Raum verlassen
            </button>
          </div>

          {session.players.map((p) => (
            <div key={p.id} className="player-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {p.id === session.hostId && <Crown size={15} color="#d97706" aria-label="Host" />}
                <strong>{p.displayName}</strong>
                {p.id === currentPlayerId && (
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>(Du)</span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className={`role-badge ${p.role}`}>
                  {p.role === 'hider' ? 'Verstecker' : p.role === 'seeker' ? 'Sucher' : 'Zuschauer'}
                </span>
                {p.ready && <CheckCircle2 size={16} color="#1b998b" aria-label="Bereit" />}
              </div>
            </div>
          ))}

          {me && (
            <div className="field-grid" style={{ marginTop: 4 }}>
              <div className="field">
                <label htmlFor="my-role-select">Eigene Rolle</label>
                <select
                  id="my-role-select"
                  className="select"
                  value={me.role}
                  disabled={session.status !== 'lobby'}
                  onChange={(e) => onUpdatePlayerState({ role: e.target.value as PlayerRole })}
                >
                  <option value="hider">Verstecker</option>
                  <option value="seeker">Sucher</option>
                  <option value="spectator">Zuschauer</option>
                </select>
              </div>
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className={`btn ${me.ready ? 'btn-emerald' : 'btn-secondary'}`}
                  onClick={() => onUpdatePlayerState({ ready: !me.ready })}
                >
                  {me.ready ? 'Bereit ✓' : 'Als bereit markieren'}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="section-box">
          <div className="section-title">
            <Compass size={16} />
            <span>Region & Automatische Skalierung</span>
          </div>
          {isHost && session.status === 'lobby' && (
            <div className="field">
              <label htmlFor="live-region-select">Spielregion wechseln</label>
              <select
                id="live-region-select"
                className="select"
                value={session.region.presetId || 'custom'}
                onChange={(e) => switchSessionRegion(e.target.value)}
              >
                {regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} (Radius {r.radiusKm} km)
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="stat-strip">
            <div className="stat-tile">
              <div className="stat-label">Versteckzeit</div>
              <div className="stat-value">{session.settings.hidingTimeMinutes} Min.</div>
            </div>
            <div className="stat-tile">
              <div className="stat-label">Endspiel-Zone</div>
              <div className="stat-value">{session.settings.endgameRadiusMeters} m</div>
            </div>
            <div className="stat-tile">
              <div className="stat-label">Radar-Stufen</div>
              <div className="stat-value">{sessionScaled.radarRadiiKm.slice(0, 4).join('/')} km</div>
            </div>
            <div className="stat-tile">
              <div className="stat-label">Draft-Budget</div>
              <div className="stat-value">
                {session.settings.draftMode.enabled
                  ? `Max. ${session.settings.draftMode.maxDeckPower}`
                  : 'Aus'}
              </div>
            </div>
          </div>
          <div className="info-banner">
            <strong>Vorgeschlagener Startpunkt:</strong> {session.region.suggestedStart.name} —{' '}
            {session.region.suggestedStart.reason}
          </div>
        </div>

        <div className="section-box">
          <div className="section-title">
            <Sliders size={16} />
            <span>Regelset & Aktive Patches ({activeConfig.ruleset.name})</span>
          </div>

          {isHost && session.status === 'lobby' && (
            <div className="field-grid">
              <div className="field">
                <label htmlFor="session-ruleset">Regelset</label>
                <select
                  id="session-ruleset"
                  className="select"
                  value={session.rulesetId}
                  onChange={async (e) => {
                    const nextId = e.target.value;
                    const nextResolved = kernel.resolveGameConfiguration({
                      rulesetId: nextId,
                      activePatchIds: session.activePatchIds,
                      activePluginIds: session.activePluginIds,
                      regionRadiusKm: session.region.radiusKm,
                      baseSettings: session.settings,
                    });
                    await onUpdateSession({
                      rulesetId: nextId,
                      settings: nextResolved.recommendedSettings,
                    });
                  }}
                >
                  {rulesets.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="session-overlay-mode">Kartenoverlay-Modus</label>
                <select
                  id="session-overlay-mode"
                  className="select"
                  value={session.settings.overlayMode}
                  onChange={(e) =>
                    onUpdateSession({
                      settings: { ...session.settings, overlayMode: e.target.value as OverlayMode },
                    })
                  }
                >
                  <option value="auto">Automatisch bei Antwort</option>
                  <option value="manual">Manuell durch Spieler</option>
                </select>
              </div>
            </div>
          )}

          <div className="patch-grid">
            {patches.map((patch) => {
              const selected = session.activePatchIds.includes(patch.id);
              return (
                <button
                  key={patch.id}
                  type="button"
                  disabled={!isHost || session.status !== 'lobby'}
                  className={`patch-toggle ${selected ? 'selected' : ''}`}
                  onClick={() => toggleSessionPatch(patch.id)}
                >
                  <strong>
                    {selected ? '✓ ' : ''}
                    {patch.name}
                  </strong>
                  <span>{patch.description}</span>
                </button>
              );
            })}
          </div>

          {isHost && session.status === 'lobby' && (
            <label className="toggle-switch">
              <span>Draft-Modus (Eigenes Deck bis Max. {session.settings.draftMode.maxDeckPower} Punkte)</span>
              <input
                type="checkbox"
                checked={session.settings.draftMode.enabled}
                onChange={(e) =>
                  onUpdateSession({
                    settings: {
                      ...session.settings,
                      draftMode: { ...session.settings.draftMode, enabled: e.target.checked },
                    },
                  })
                }
              />
            </label>
          )}
        </div>

        {isHost && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {session.status === 'lobby' && session.settings.draftMode.enabled && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onTransitionStatus('drafting')}
              >
                <Sparkles size={16} />
                <span>Deck-Draft starten</span>
              </button>
            )}
            {(session.status === 'lobby' || session.status === 'drafting') && (
              <button
                type="button"
                className="btn btn-emerald"
                onClick={() => onTransitionStatus('hiding')}
              >
                <Play size={16} />
                <span>Versteckphase starten ({session.settings.hidingTimeMinutes} Min.)</span>
              </button>
            )}
            {session.status === 'hiding' && (
              <button
                type="button"
                className="btn btn-coral"
                onClick={() => onTransitionStatus('seeking')}
              >
                <Play size={16} />
                <span>Suchphase jetzt starten</span>
              </button>
            )}
            {session.status === 'seeking' && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onTransitionStatus('finished')}
              >
                <span>Runde beenden</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="panel-body">
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          className={`btn ${mode === 'create' ? 'btn-primary' : 'btn-secondary'}`}
          style={{ flex: 1 }}
          onClick={() => setMode('create')}
        >
          <Plus size={16} />
          <span>Raum erstellen</span>
        </button>
        <button
          type="button"
          className={`btn ${mode === 'join' ? 'btn-primary' : 'btn-secondary'}`}
          style={{ flex: 1 }}
          onClick={() => setMode('join')}
        >
          <UserPlus size={16} />
          <span>Mit Code beitreten</span>
        </button>
      </div>

      {error && (
        <div className="alert-banner" role="alert">
          {error}
        </div>
      )}

      {mode === 'join' ? (
        <form onSubmit={handleJoin} className="section-box">
          <div className="section-title">
            <UserPlus size={16} />
            <span>Einladung annehmen</span>
          </div>
          <div className="field-grid">
            <div className="field">
              <label htmlFor="join-code">6-stelliger Raumcode</label>
              <input
                id="join-code"
                className="input mono"
                maxLength={6}
                placeholder="Z. B. X7K9MP"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="join-name">Dein Spielername</label>
              <input
                id="join-name"
                className="input"
                maxLength={40}
                value={joinName}
                onChange={(e) => setJoinName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="join-role">Rolle</label>
              <select
                id="join-role"
                className="select"
                value={joinRole}
                onChange={(e) => setJoinRole(e.target.value as PlayerRole)}
              >
                <option value="seeker">Sucher</option>
                <option value="hider">Verstecker</option>
                <option value="spectator">Zuschauer</option>
              </select>
            </div>
          </div>
          <button type="submit" className="btn btn-coral" disabled={busy || joinCode.trim().length < 4}>
            {busy ? 'Trete bei...' : 'Raum beitreten'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleCreate} className="panel-body" style={{ padding: 0 }}>
          <div className="section-box">
            <div className="section-title">
              <Crown size={16} />
              <span>Raum & Host</span>
            </div>
            <div className="field-grid">
              <div className="field">
                <label htmlFor="room-name">Raumname</label>
                <input
                  id="room-name"
                  className="input"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="host-name">Dein Name (Host)</label>
                <input
                  id="host-name"
                  className="input"
                  value={hostName}
                  onChange={(e) => setHostName(e.target.value)}
                  required
                />
              </div>
            </div>
          </div>

          <div className="section-box">
            <div className="section-title">
              <Compass size={16} />
              <span>Region & automatische Distanz-/Zeit-Skalierung</span>
            </div>
            <div className="field">
              <label htmlFor="region-select">Region auswählen</label>
              <select
                id="region-select"
                className="select"
                value={selectedRegionId}
                onChange={(e) => setSelectedRegionId(e.target.value)}
              >
                {regions.map((reg) => (
                  <option key={reg.id} value={reg.id}>
                    {reg.name} ({reg.country}, {reg.radiusKm} km)
                  </option>
                ))}
                <option value="custom">Eigene Koordinaten & Radius definieren...</option>
              </select>
            </div>

            {selectedRegionId === 'custom' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="field-grid">
                  <div className="field">
                    <label htmlFor="custom-reg-name">Ort / Regionsname</label>
                    <input
                      id="custom-reg-name"
                      className="input"
                      placeholder="Z. B. Köln, Zürich, Paris..."
                      value={customRegionName}
                      onChange={(e) => setCustomRegionName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="custom-lat">Breitengrad (Lat)</label>
                    <input
                      id="custom-lat"
                      type="number"
                      step="0.001"
                      className="input mono"
                      value={customCenterLat}
                      onChange={(e) => setCustomCenterLat(Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="custom-lng">Längengrad (Lng)</label>
                    <input
                      id="custom-lng"
                      type="number"
                      step="0.001"
                      className="input mono"
                      value={customCenterLng}
                      onChange={(e) => setCustomCenterLng(Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="custom-rad">Radius (km)</label>
                    <input
                      id="custom-rad"
                      type="number"
                      min={2}
                      max={1200}
                      className="input mono"
                      value={customRadiusKm}
                      onChange={(e) => setCustomRadiusKm(Number(e.target.value))}
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={customGeoBusy}
                    onClick={handleLookupCustomRegion}
                  >
                    <Search size={14} />
                    <span>{customGeoBusy ? 'Suche...' : 'Region nach Name finden'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={customGeoBusy}
                    onClick={handleSuggestCustomStart}
                  >
                    <Compass size={14} />
                    <span>Startpunkt-Bahnhof vorschlagen</span>
                  </button>
                </div>
                {customSuggestedStart && (
                  <div className="info-banner">
                    <strong>Startpunkt-Vorschlag:</strong> {customSuggestedStart.name} —{' '}
                    {customSuggestedStart.reason}
                  </div>
                )}
              </div>
            )}

            <div className="stat-strip">
              <div className="stat-tile">
                <div className="stat-label">Skala</div>
                <div className="stat-value">
                  {scaled.scaleTier === 'small' ? 'Stadt' : scaled.scaleTier === 'medium' ? 'Region' : 'Land'}
                </div>
              </div>
              <div className="stat-tile">
                <div className="stat-label">Versteckzeit</div>
                <div className="stat-value">{resolved.recommendedSettings.hidingTimeMinutes} Min.</div>
              </div>
              <div className="stat-tile">
                <div className="stat-label">Endspiel-Zone</div>
                <div className="stat-value">{resolved.recommendedSettings.endgameRadiusMeters} m</div>
              </div>
              <div className="stat-tile">
                <div className="stat-label">Thermometer</div>
                <div className="stat-value">{scaled.thermometerDistancesKm.slice(0, 3).join('/')} km</div>
              </div>
            </div>

            {currentPreset && (
              <div className="info-banner">
                <strong>Startpunkt-Vorschlag:</strong> {currentPreset.suggestedStartName} —{' '}
                {currentPreset.suggestedStartReason}
              </div>
            )}
          </div>

          <div className="section-box">
            <div className="section-title">
              <Sliders size={16} />
              <span>Regelset, Patches & Raumregeln</span>
            </div>

            <div className="field-grid">
              <div className="field">
                <label htmlFor="ruleset-select">Regelset</label>
                <select
                  id="ruleset-select"
                  className="select"
                  value={selectedRulesetId}
                  onChange={(e) => setSelectedRulesetId(e.target.value)}
                >
                  {rulesets.map((rs) => (
                    <option key={rs.id} value={rs.id}>
                      {rs.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="overlay-mode">Kartenoverlay-Modus</label>
                <select
                  id="overlay-mode"
                  className="select"
                  value={overlayMode}
                  onChange={(e) => setOverlayMode(e.target.value as OverlayMode)}
                >
                  <option value="auto">Automatisch (bei beantworteten Fragen)</option>
                  <option value="manual">Manuell durch Spieler hinzufügen</option>
                </select>
              </div>
            </div>

            <div className="patch-grid">
              {patches.map((patch) => {
                const selected = selectedPatchIds.includes(patch.id);
                return (
                  <button
                    key={patch.id}
                    type="button"
                    className={`patch-toggle ${selected ? 'selected' : ''}`}
                    onClick={() => togglePatch(patch.id)}
                  >
                    <strong>
                      {selected ? '✓ ' : ''}
                      {patch.name}
                    </strong>
                    <span>{patch.description}</span>
                  </button>
                );
              })}
            </div>

            <label className="toggle-switch">
              <span>Theoretische Maximal-Reichweite im Fahrplan erlauben</span>
              <input
                type="checkbox"
                checked={allowReachability}
                onChange={(e) => setAllowReachability(e.target.checked)}
              />
            </label>

            <label className="toggle-switch">
              <span>Optionalen Draft-Modus aktivieren (Deck aus Kartenbudget bauen)</span>
              <input
                type="checkbox"
                checked={draftEnabled}
                onChange={(e) => setDraftEnabled(e.target.checked)}
              />
            </label>

            {draftEnabled && (
              <div className="field">
                <label htmlFor="max-deck-power">Maximale Gesamtstärke des Decks</label>
                <input
                  id="max-deck-power"
                  type="number"
                  min={15}
                  max={180}
                  className="input mono"
                  value={maxDeckPower}
                  onChange={(e) => setMaxDeckPower(Number(e.target.value))}
                />
              </div>
            )}
          </div>

          <button type="submit" className="btn btn-coral" disabled={busy}>
            {busy ? 'Erstelle Raum...' : 'Spielraum jetzt eröffnen'}
          </button>
        </form>
      )}
    </div>
  );
}
