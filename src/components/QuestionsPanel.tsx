import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Camera,
  Check,
  Clock,
  Crosshair,
  HelpCircle,
  Layers,
  Send,
  Shuffle,
} from 'lucide-react';
import type { PluginKernel } from '../core/plugins/kernel';
import type { IGeometryAdapter, MapProviderRenderProps } from '../core/adapters/types';
import type { CardInstance, GameQuestion, GameSession, LatLng } from '../core/types/game';
import {
  buildPinOverlayFeature,
  buildRadarOverlayFeature,
  buildThermometerOverlayFeature,
} from '../core/game/overlayEngine';
import { expandStandardDeck } from '../core/game/deckEngine';
import {
  compressImageFileToDataUrl,
  extractPhotoCaptureMetadata,
  formatCaptureTransparency,
} from '../core/game/photoMetadata';
import { scaleRegionParameters } from '../core/game/regionScaler';

interface QuestionsPanelProps {
  kernel: PluginKernel;
  geometry: IGeometryAdapter;
  session: GameSession | null;
  currentPlayerId: string | null;
  pendingPoints: LatLng[];
  onSetPickMode: (mode: MapProviderRenderProps['interactivePickMode'], clearPoints?: boolean) => void;
  onAskQuestion: (input: {
    category: string;
    prompt: string;
    paramsJson: string;
    costDraw: number;
    costKeep: number;
  }) => Promise<void>;
  onAnswerQuestion: (
    questionId: string,
    input: {
      answerText?: string;
      answerBoolean?: boolean;
      answerPhotoDataUrl?: string;
      answerPhotoIsPrepared?: boolean;
      answerPhotoCapturedAt?: number;
      answerPhotoWeatherNote?: string;
      preparedPhotoId?: string;
      fallbackPool?: CardInstance[];
      autoOverlay?: {
        type: string;
        label: string;
        geoJsonString: string;
        style: { color: string; hatch?: boolean; opacity?: number };
      };
    }
  ) => Promise<void>;
  onVetoQuestion: (questionId: string, fallbackPool: CardInstance[]) => Promise<void>;
  onRandomizeQuestion: (questionId: string, nextPrompt?: string) => Promise<void>;
  onAddManualOverlay: (input: {
    type: string;
    label: string;
    source: 'auto' | 'manual';
    questionId?: string;
    geoJsonString: string;
    style: { color: string; hatch?: boolean; opacity?: number };
  }) => Promise<void>;
}

export function QuestionsPanel({
  kernel,
  geometry,
  session,
  currentPlayerId,
  pendingPoints,
  onSetPickMode,
  onAskQuestion,
  onAnswerQuestion,
  onVetoQuestion,
  onRandomizeQuestion,
  onAddManualOverlay,
}: QuestionsPanelProps) {
  const resolved = useMemo(() => {
    if (!session) return null;
    return kernel.resolveGameConfiguration({
      rulesetId: session.rulesetId,
      activePatchIds: session.activePatchIds,
      activePluginIds: session.activePluginIds,
      regionRadiusKm: session.region.radiusKm,
      baseSettings: session.settings,
    });
  }, [kernel, session]);

  const templates = resolved?.questionTypes ?? [];
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(templates[0]?.id ?? 'q.classic.radar');
  const [radiusKm, setRadiusKm] = useState<number>(5);
  const [customNote, setCustomNote] = useState<string>('');
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [selectedPrepPhoto, setSelectedPrepPhoto] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!session || !resolved) {
    return (
      <div className="panel-body">
        <div className="info-banner">
          Bitte zuerst im Tab <strong>Lobby & Setup</strong> einen Raum betreten.
        </div>
      </div>
    );
  }

  const scaled = scaleRegionParameters(session.region.radiusKm);
  const me = session.players.find((p) => p.id === currentPlayerId);
  const activeTemplate = templates.find((t) => t.id === selectedTemplateId) ?? templates[0];
  const fallbackPool = expandStandardDeck(resolved.cards);
  const now = Date.now();
  const activeLocks = (session.categoryLocks || []).filter((l) => l.lockedUntil > now);

  const buildRenderedPrompt = () => {
    if (!activeTemplate) return customNote.trim() || 'Frage';
    let text = activeTemplate.promptTemplate
      .replace('{radiusKm}', String(radiusKm))
      .replace('{distanceKm}', String(radiusKm))
      .replace('{maxTargets}', String(scaled.tentaclesMaxTargets));
    if (customNote.trim()) {
      text += ` (${customNote.trim()})`;
    }
    return text;
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTemplate) return;
    setBusy(true);
    setError(null);
    try {
      const params: Record<string, unknown> = {
        templateId: activeTemplate.id,
        autoOverlayType: activeTemplate.autoOverlayType,
        radiusKm,
        points: pendingPoints,
      };
      if (pendingPoints.length === 0 && activeTemplate.category === 'radar') {
        params.points = [session.region.suggestedStart.position];
      }
      await onAskQuestion({
        category: activeTemplate.category,
        prompt: buildRenderedPrompt(),
        paramsJson: JSON.stringify(params),
        costDraw: activeTemplate.costDraw,
        costKeep: activeTemplate.costKeep,
      });
      setCustomNote('');
      onSetPickMode('none', true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Frage konnte nicht gesendet werden.');
    } finally {
      setBusy(false);
    }
  };

  const computeAutoOverlayForQuestion = (
    q: GameQuestion,
    answerBoolean?: boolean,
    thermoAnswer?: 'warmer' | 'colder'
  ) => {
    if (!session || session.settings.overlayMode !== 'auto') return undefined;
    try {
      const params = JSON.parse(q.paramsJson || '{}');
      const pts: LatLng[] = Array.isArray(params.points) ? params.points : [];
      if (q.category === 'radar') {
        const center = pts[0] || session.region.suggestedStart.position;
        const r = Number(params.radiusKm) || 5;
        const built = buildRadarOverlayFeature(
          geometry,
          center,
          r,
          session.region,
          Boolean(answerBoolean)
        );
        return {
          type: built.type,
          label: built.label,
          geoJsonString: JSON.stringify(built.feature),
          style: {
            color: answerBoolean ? '#1d6fa5' : '#e63946',
            hatch: true,
            opacity: 0.34,
          },
        };
      }
      if (q.category === 'thermometer' && pts.length >= 2 && thermoAnswer) {
        const built = buildThermometerOverlayFeature(
          geometry,
          pts[0],
          pts[1],
          thermoAnswer,
          session.region
        );
        return {
          type: 'thermometer',
          label: built.label,
          geoJsonString: JSON.stringify(built.feature),
          style: { color: '#d97706', hatch: true, opacity: 0.34 },
        };
      }
      if (pts[0]) {
        return {
          type: 'clue_pin',
          label: q.prompt.slice(0, 80),
          geoJsonString: JSON.stringify(buildPinOverlayFeature(pts[0], q.prompt)),
          style: { color: '#1b998b', hatch: false, opacity: 0.9 },
        };
      }
    } catch {
      return undefined;
    }
    return undefined;
  };

  const handleQuickBooleanAnswer = async (q: GameQuestion, boolVal: boolean, thermo?: 'warmer' | 'colder') => {
    setBusy(true);
    setError(null);
    try {
      const autoOverlay = computeAutoOverlayForQuestion(q, boolVal, thermo);
      await onAnswerQuestion(q.id, {
        answerBoolean: boolVal,
        answerText: thermo
          ? thermo === 'warmer'
            ? 'Wärmer (näher am 2. Punkt)'
            : 'Kälter (weiter weg vom 2. Punkt)'
          : boolVal
            ? 'JA'
            : 'NEIN',
        fallbackPool,
        autoOverlay,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Antwort fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendPreparedPhoto = async (q: GameQuestion) => {
    const pid = selectedPrepPhoto[q.id];
    if (!pid) return;
    setBusy(true);
    setError(null);
    try {
      await onAnswerQuestion(q.id, {
        preparedPhotoId: pid,
        answerText: answerDrafts[q.id] || 'Foto-Antwort gesendet (vorbereitete Aufnahme).',
        fallbackPool,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Foto-Antwort fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const handleDirectPhotoUpload = async (
    q: GameQuestion,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const [meta, dataUrl] = await Promise.all([
        extractPhotoCaptureMetadata(file),
        compressImageFileToDataUrl(file),
      ]);
      const isOlderThanTwoMins = Date.now() - meta.capturedAt > 120_000;
      await onAnswerQuestion(q.id, {
        answerText: answerDrafts[q.id] || 'Foto-Antwort eingesendet.',
        answerPhotoDataUrl: dataUrl,
        answerPhotoIsPrepared: isOlderThanTwoMins,
        answerPhotoCapturedAt: meta.capturedAt,
        answerPhotoWeatherNote: isOlderThanTwoMins ? 'Ältere Aufnahme erkannt (EXIF/Datei)' : 'Live aufgenommen',
        fallbackPool,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Foto konnte nicht hochgeladen werden.');
    } finally {
      setBusy(false);
    }
  };

  const myPhotos = (session.myPreparedPhotos ?? []).filter((p) => !p.usedInQuestionId);

  return (
    <div className="panel-body">
      {error && (
        <div className="alert-banner" role="alert">
          {error}
        </div>
      )}

      {activeLocks.length > 0 && (
        <div className="alert-banner" style={{ background: '#fff3cd', borderColor: '#ffecb5', color: '#664d03' }}>
          <strong>Stärkere Vetos aktiv:</strong>{' '}
          {activeLocks
            .map((l) => `${l.category} gesperrt (${Math.ceil((l.lockedUntil - now) / 60000)} Min.)`)
            .join(' · ')}
        </div>
      )}

      <form onSubmit={handleAsk} className="section-box">
        <div className="section-title">
          <HelpCircle size={16} />
          <span>Suchfrage stellen ({me?.role === 'hider' ? 'Vorschau' : 'Sucher-Aktion'})</span>
        </div>

        <div className="field-grid">
          <div className="field">
            <label htmlFor="q-template">Frage aus Regelset / Plugins</label>
            <select
              id="q-template"
              className="select"
              value={activeTemplate?.id || ''}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
            >
              {templates.map((qt) => (
                <option key={qt.id} value={qt.id}>
                  [{qt.category.toUpperCase()}] {qt.title} (Ziehe {qt.costDraw}, behalte {qt.costKeep})
                </option>
              ))}
            </select>
          </div>

          {activeTemplate &&
            (activeTemplate.category === 'radar' || activeTemplate.category === 'thermometer') && (
              <div className="field">
                <label htmlFor="q-radius">Skalierte Distanz (km)</label>
                <select
                  id="q-radius"
                  className="select"
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(Number(e.target.value))}
                >
                  {(activeTemplate.category === 'radar'
                    ? scaled.radarRadiiKm
                    : scaled.thermometerDistancesKm
                  ).map((d) => (
                    <option key={d} value={d}>
                      {d} km
                    </option>
                  ))}
                </select>
              </div>
            )}
        </div>

        {activeTemplate && (
          <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            <strong>Vorschau:</strong> {buildRenderedPrompt()}
          </div>
        )}

        <div className="field-grid">
          <div className="field">
            <label htmlFor="q-note">Zusatzangabe (optional)</label>
            <input
              id="q-note"
              className="input"
              placeholder="Z. B. Bezugspunkt Alexanderplatz"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
            />
          </div>
          <div className="field" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                onSetPickMode(
                  activeTemplate?.category === 'thermometer' ? 'polygon_point' : 'circle_center',
                  true
                )
              }
            >
              <Crosshair size={14} />
              <span>Kartenpunkt wählen ({pendingPoints.length})</span>
            </button>
          </div>
        </div>

        <button type="submit" className="btn btn-coral" disabled={busy || !activeTemplate}>
          <Send size={15} />
          <span>Frage absenden</span>
        </button>
      </form>

      {/* Questions Feed */}
      <div className="section-box">
        <div className="section-title">
          <span>Fragen-Verlauf ({session.questions.length})</span>
        </div>

        {session.questions.length === 0 ? (
          <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            Noch keine Fragen gestellt.
          </span>
        ) : (
          session.questions.map((q) => {
            const isPhotoQuestion = q.category === 'photo';
            const canManuallyOverlay =
              q.status === 'answered' &&
              session.settings.overlayMode === 'manual' &&
              !session.overlays.some((o) => o.questionId === q.id);

            return (
              <div key={q.id} className="question-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                  <span className="role-badge spectator mono">{q.category.toUpperCase()}</span>
                  <span
                    className={`role-badge ${
                      q.status === 'answered' ? 'hider' : q.status === 'vetoed' ? 'seeker' : 'spectator'
                    }`}
                  >
                    {q.status === 'open'
                      ? 'Offen'
                      : q.status === 'answered'
                        ? 'Beantwortet'
                        : q.status === 'vetoed'
                          ? 'Veto'
                          : 'Zufallstausch'}
                  </span>
                </div>

                <strong style={{ fontSize: '0.9rem', marginTop: 4 }}>{q.prompt}</strong>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Von {q.askedByName} · Verstecker zieht {q.costDraw}, behält {q.costKeep}
                </span>

                {q.status === 'answered' && (
                  <div className="answer-box">
                    <div>
                      <strong>Antwort:</strong> {q.answerText || (q.answerBoolean ? 'JA' : 'NEIN')}
                    </div>

                    {q.answerPhotoDataUrl && (
                      <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {q.answerPhotoIsPrepared && q.answerPhotoCapturedAt && (
                          <div className="prepared-transparency-badge" role="status">
                            <AlertTriangle size={15} />
                            <div>
                              <strong>Vorbereitetes Foto verwendet!</strong>
                              <div className="mono" style={{ fontSize: '0.76rem' }}>
                                <Clock size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                                {formatCaptureTransparency(q.answerPhotoCapturedAt, q.answeredAt || Date.now()).fullBadgeText}
                              </div>
                              {q.answerPhotoWeatherNote && (
                                <div style={{ fontSize: '0.74rem' }}>
                                  Wetter/Licht bei Aufnahme: {q.answerPhotoWeatherNote}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                        <img
                          src={q.answerPhotoDataUrl}
                          alt="Antwort-Foto"
                          style={{ maxWidth: '100%', maxHeight: 220, borderRadius: 8, objectFit: 'cover' }}
                        />
                      </div>
                    )}

                    {canManuallyOverlay && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ marginTop: 8 }}
                        onClick={() => {
                          const built = computeAutoOverlayForQuestion(q, q.answerBoolean);
                          if (built) {
                            onAddManualOverlay({
                              ...built,
                              source: 'manual',
                              questionId: q.id,
                            });
                          }
                        }}
                      >
                        <Layers size={14} />
                        <span>Manuell als Kartenoverlay einzeichnen</span>
                      </button>
                    )}
                  </div>
                )}

                {q.status === 'open' && (
                  <div className="hider-actions-box">
                    {q.category === 'thermometer' ? (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-emerald btn-sm"
                          disabled={busy}
                          onClick={() => handleQuickBooleanAnswer(q, true, 'warmer')}
                        >
                          Wärmer
                        </button>
                        <button
                          type="button"
                          className="btn btn-coral btn-sm"
                          disabled={busy}
                          onClick={() => handleQuickBooleanAnswer(q, false, 'colder')}
                        >
                          Kälter
                        </button>
                      </div>
                    ) : !isPhotoQuestion ? (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-emerald btn-sm"
                          disabled={busy}
                          onClick={() => handleQuickBooleanAnswer(q, true)}
                        >
                          <Check size={14} />
                          <span>JA</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-coral btn-sm"
                          disabled={busy}
                          onClick={() => handleQuickBooleanAnswer(q, false)}
                        >
                          NEIN
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <input
                          className="input"
                          placeholder="Optionale Bildnotiz..."
                          value={answerDrafts[q.id] || ''}
                          onChange={(e) =>
                            setAnswerDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))
                          }
                        />
                        {myPhotos.length > 0 && (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <select
                              className="select"
                              style={{ flex: 1 }}
                              value={selectedPrepPhoto[q.id] || ''}
                              onChange={(e) =>
                                setSelectedPrepPhoto((prev) => ({
                                  ...prev,
                                  [q.id]: e.target.value,
                                }))
                              }
                            >
                              <option value="">Vorbereitetes Foto wählen ({myPhotos.length} bereit)...</option>
                              {myPhotos.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.label} ({formatCaptureTransparency(p.capturedAt).clockText})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={busy || !selectedPrepPhoto[q.id]}
                              onClick={() => handleSendPreparedPhoto(q)}
                            >
                              Vorab-Foto senden
                            </button>
                          </div>
                        )}
                        <label className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start', cursor: 'pointer' }}>
                          <Camera size={14} />
                          <span>Live-Foto aufnehmen / hochladen</span>
                          <input
                            type="file"
                            accept="image/*"
                            hidden
                            disabled={busy}
                            onChange={(e) => handleDirectPhotoUpload(q, e)}
                          />
                        </label>
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busy}
                        onClick={() => onVetoQuestion(q.id, fallbackPool)}
                      >
                        <Ban size={13} />
                        <span>
                          Veto{session.settings.vetoLocksCategory ? ` (+${session.settings.vetoCooldownMinutes}m Sperre)` : ''}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busy}
                        onClick={() => {
                          const alt = templates.find(
                            (t) => t.category === q.category && t.promptTemplate !== q.prompt
                          );
                          onRandomizeQuestion(q.id, alt?.promptTemplate);
                        }}
                      >
                        <Shuffle size={13} />
                        <span>Randomize</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
