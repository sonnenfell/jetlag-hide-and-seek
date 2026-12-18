import { useState } from 'react';
import { CheckCircle2, Download, Plus, Puzzle, Upload } from 'lucide-react';
import type { PluginKernel } from '../core/plugins/kernel';
import { validatePluginManifestJson } from '../core/plugins/kernel';
import type { PluginManifest } from '../core/plugins/schema';
import type { GameSession } from '../core/types/game';

interface PluginStudioPanelProps {
  kernel: PluginKernel;
  session: GameSession | null;
  currentPlayerId: string | null;
  onSavePlugin: (manifest: PluginManifest) => Promise<void>;
  onToggleRoomPlugin: (pluginId: string) => Promise<void>;
}

const TEMPLATES: Record<string, PluginManifest> = {
  patch: {
    id: 'user.patch.sprint',
    name: 'Abend-Sprint Patch',
    version: '1.0.0',
    author: 'Community',
    description: 'Kürzere Versteckzeit, stärkere Vetos und doppelte Flüche.',
    isBuiltin: false,
    tags: ['patch', 'sprint'],
    rulesets: [],
    patches: [
      {
        id: 'patch.user_sprint',
        name: 'Abend-Sprint (35% kürzeres Verstecken)',
        description: 'Ideal für schnelle 90-Minuten-Runden am Abend.',
        modifications: {
          hidingTimeMultiplier: 0.65,
          vetoLocksCategory: true,
          vetoCooldownMinutes: 10,
          vetoBonusDraw: 1,
        },
      },
    ],
    cards: [],
    questionTypes: [],
    mapLayers: [],
    regions: [],
  },
  ruleset: {
    id: 'user.ruleset.blitz',
    name: 'Hide & Seek Blitz Regelset',
    version: '1.0.0',
    author: 'Community',
    description: 'Kompaktes Regelset mit schnellerem Tempo und eigener Karte.',
    isBuiltin: false,
    tags: ['ruleset'],
    rulesets: [
      {
        id: 'user_blitz',
        name: 'Hide & Seek Blitz',
        tagline: 'Schnelle Runden mit kleinem Endspiel-Radius',
        description: 'Optimiert für 1-Stunden-Stadtrunden ohne lange Wartezeiten.',
        hidingTimeMultiplier: 0.55,
        endgameRadiusMultiplier: 0.8,
        handLimit: 5,
        defaultMaxDeckPower: 30,
        allowedTransitModes: ['sbahn', 'ubahn', 'tram', 'bus'],
        allowPhotoQuestions: true,
        cardIds: [],
        questionIds: [],
      },
    ],
    patches: [],
    cards: [
      {
        id: 'user.blitz_bonus_12',
        name: '+12 Min. Turbo-Bonus',
        kind: 'time_bonus',
        description: 'Spezial-Bonus für das Blitz-Regelset.',
        powerCost: 5,
        copies: 2,
        minutesBonus: 12,
        effectKey: 'time_bonus',
      },
    ],
    questionTypes: [
      {
        id: 'q.user.blitz_landmark',
        category: 'custom',
        title: 'Wahrzeichen-Check',
        promptTemplate: 'Siehst du ein öffentliches Denkmal oder einen Brunnen von deinem Standort?',
        description: 'Schnelle Ja/Nein-Sichtfrage.',
        costDraw: 2,
        costKeep: 1,
        requiresPhoto: false,
        autoOverlayType: 'clue_pin',
      },
    ],
    mapLayers: [],
    regions: [],
  },
  layer: {
    id: 'user.layer.cycling',
    name: 'CyclOSM Fahrrad-Layer',
    version: '1.0.0',
    author: 'Community',
    description: 'Fügt CyclOSM als zusätzlichen Karten-Toggle in der Karte hinzu.',
    isBuiltin: false,
    tags: ['map', 'layer'],
    rulesets: [],
    patches: [],
    cards: [],
    questionTypes: [],
    mapLayers: [
      {
        id: 'cyclosm',
        name: 'CyclOSM Radwege',
        description: 'Spezielle Fahrrad- und Fußwege-Karte auf OSM-Basis.',
        provider: 'osm_tile',
        tileUrl: 'https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
        attribution: '© CyclOSM & OpenStreetMap-Mitwirkende',
        maxZoom: 19,
        opacity: 1,
      },
    ],
    regions: [],
  },
};

export function PluginStudioPanel({
  kernel,
  session,
  currentPlayerId,
  onSavePlugin,
  onToggleRoomPlugin,
}: PluginStudioPanelProps) {
  const [jsonText, setJsonText] = useState<string>(() => JSON.stringify(TEMPLATES.patch, null, 2));
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const validation = validatePluginManifestJson(jsonText);
  const manifests = kernel.listManifests();
  const isHost = !session || session.hostId === currentPlayerId;

  const handleInstallAndSave = async () => {
    if (!validation.valid || !validation.manifest) return;
    setBusy(true);
    setSaveError(null);
    setStatusMsg(null);
    try {
      await onSavePlugin(validation.manifest);
      setStatusMsg(`Plugin "${validation.manifest.name}" erfolgreich registriert und gespeichert!`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Plugin konnte nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setJsonText(text);
    e.target.value = '';
  };

  const handleExportJson = () => {
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${validation.manifest?.id || 'jetlag-plugin'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="panel-body">
      <div className="section-box">
        <div className="section-title">
          <Puzzle size={16} />
          <span>Installierte Core- & User-Plugins ({manifests.length})</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {manifests.map((m) => {
            const activeInRoom = !session || m.isBuiltin || session.activePluginIds.includes(m.id);
            return (
              <div key={m.id} className="player-row">
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{m.name}</strong>
                    <span className="role-badge spectator mono">v{m.version}</span>
                    <span className={`role-badge ${m.isBuiltin ? 'hider' : 'lobby'}`}>
                      {m.isBuiltin ? 'Core-Plugin' : 'User-Extension'}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {m.description}
                  </div>
                </div>
                {!m.isBuiltin && session && (
                  <button
                    type="button"
                    disabled={!isHost}
                    className={`btn btn-sm ${activeInRoom ? 'btn-emerald' : 'btn-secondary'}`}
                    onClick={() => onToggleRoomPlugin(m.id)}
                  >
                    {activeInRoom ? 'Aktiv ✓' : 'Aktivieren'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* User Extension JSON Editor */}
      <div className="section-box">
        <div className="section-title">
          <Plus size={16} />
          <span>User Plugin / Extension Studio</span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setJsonText(JSON.stringify(TEMPLATES.patch, null, 2))}
          >
            Vorlage: Balance-Patch
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setJsonText(JSON.stringify(TEMPLATES.ruleset, null, 2))}
          >
            Vorlage: Regelset + Karten
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setJsonText(JSON.stringify(TEMPLATES.layer, null, 2))}
          >
            Vorlage: Karten-Layer
          </button>
          <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
            <Upload size={13} />
            <span>JSON importieren</span>
            <input type="file" accept=".json,application/json" hidden onChange={handleImportFile} />
          </label>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportJson}>
            <Download size={13} />
            <span>Export</span>
          </button>
        </div>

        <textarea
          className="textarea mono"
          rows={13}
          style={{ fontSize: '0.78rem', lineHeight: 1.45 }}
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          aria-label="Plugin Manifest JSON Editor"
        />

        {validation.valid ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', color: 'var(--brand-emerald)', fontWeight: 600 }}>
            <CheckCircle2 size={15} />
            <span>Schema gültig — bereit zur Registrierung im PluginKernel.</span>
          </div>
        ) : (
          <div className="alert-banner" role="alert">
            {validation.errors.join(' · ')}
          </div>
        )}

        {saveError && (
          <div className="alert-banner" role="alert">
            {saveError}
          </div>
        )}

        {statusMsg && (
          <div className="info-banner" role="status">
            {statusMsg}
          </div>
        )}

        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !validation.valid}
          onClick={handleInstallAndSave}
        >
          {busy ? 'Speichere Extension...' : 'Extension im Spiel installieren & speichern'}
        </button>
      </div>
    </div>
  );
}
