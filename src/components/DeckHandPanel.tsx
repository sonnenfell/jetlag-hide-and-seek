import { useMemo, useState } from 'react';
import { Flame, Layers, Plus, Shuffle, Sparkles, Timer, Trash2 } from 'lucide-react';
import type { PluginKernel } from '../core/plugins/kernel';
import type { CardInstance, GameSession } from '../core/types/game';
import {
  autoFillBalancedDraft,
  buildDraftDeckInstances,
  expandStandardDeck,
  validateDraftDeck,
} from '../core/game/deckEngine';

interface DeckHandPanelProps {
  kernel: PluginKernel;
  session: GameSession | null;
  currentPlayerId: string | null;
  onSubmitDraft: (cards: CardInstance[], draftSubmitted: boolean) => Promise<void>;
  onDrawCards: (count: number, keepCount: number, fallbackPool: CardInstance[]) => Promise<void>;
  onKeepPending: (instanceIds: string[]) => Promise<void>;
  onPlayCard: (input: {
    instanceId: string;
    discardIds?: string[];
    duplicateCardId?: string;
  }) => Promise<void>;
  onDiscardCards: (instanceIds: string[]) => Promise<void>;
}

export function DeckHandPanel({
  kernel,
  session,
  currentPlayerId,
  onSubmitDraft,
  onDrawCards,
  onKeepPending,
  onPlayCard,
  onDiscardCards,
}: DeckHandPanelProps) {
  const [filterKind, setFilterKind] = useState<'all' | 'time_bonus' | 'powerup' | 'curse'>('all');
  const [draftCounts, setDraftCounts] = useState<Record<string, number>>({});
  const [selectedPending, setSelectedPending] = useState<string[]>([]);
  const [duplicateSourceId, setDuplicateSourceId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  if (!session || !resolved) {
    return (
      <div className="panel-body">
        <div className="info-banner">
          Bitte zuerst im Tab <strong>Lobby & Setup</strong> einen Spielraum erstellen oder beitreten.
        </div>
      </div>
    );
  }

  const me = session.players.find((p) => p.id === currentPlayerId);
  const deck = session.myDeck;
  const catalog = resolved.cards;
  const standardPool = expandStandardDeck(catalog);
  const draftCheck = validateDraftDeck(draftCounts, catalog, session.settings.draftMode);
  const showDraftBuilder =
    session.settings.draftMode.enabled &&
    (!deck || !deck.draftSubmitted || session.status === 'drafting' || session.status === 'lobby');

  const adjustDraftCount = (cardId: string, delta: number, maxCopies: number) => {
    setDraftCounts((prev) => {
      const nextVal = Math.max(0, Math.min(maxCopies, (prev[cardId] || 0) + delta));
      return { ...prev, [cardId]: nextVal };
    });
  };

  const handleAutoFill = () => {
    setDraftCounts(autoFillBalancedDraft(catalog, session.settings.draftMode));
    setError(null);
  };

  const handleSaveDraft = async () => {
    if (!draftCheck.valid) {
      setError(draftCheck.errors.join(' '));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const instances = buildDraftDeckInstances(draftCounts, catalog);
      await onSubmitDraft(instances, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Draft konnte nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  };

  const handleInitStandard = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSubmitDraft(standardPool, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Deck konnte nicht initialisiert werden.');
    } finally {
      setBusy(false);
    }
  };

  const togglePendingCard = (instanceId: string, maxKeep: number) => {
    setSelectedPending((prev) => {
      if (prev.includes(instanceId)) return prev.filter((id) => id !== instanceId);
      if (prev.length >= maxKeep) return [...prev.slice(1), instanceId];
      return [...prev, instanceId];
    });
  };

  const confirmKeepPending = async () => {
    if (!deck?.pendingDraw || selectedPending.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await onKeepPending(selectedPending);
      setSelectedPending([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kartenauswahl fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const powerPct = Math.min(
    100,
    Math.round((draftCheck.totalPower / Math.max(1, session.settings.draftMode.maxDeckPower)) * 100)
  );

  const visibleCatalog = catalog.filter(
    (c) => filterKind === 'all' || c.kind === filterKind
  );

  return (
    <div className="panel-body">
      {me?.role === 'seeker' && (
        <div className="info-banner">
          Du spielst als <strong>Sucher</strong>. Dein eigenes Deck ist privat — Verstecker-Karten bleiben bis zum Ausspielen verborgen.
        </div>
      )}

      {error && (
        <div className="alert-banner" role="alert">
          {error}
        </div>
      )}

      {showDraftBuilder && (
        <div className="section-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div className="section-title">
              <Sparkles size={16} />
              <span>Deck Draft-Modus</span>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleAutoFill}>
              <Shuffle size={14} />
              <span>Auto-Fill</span>
            </button>
          </div>

          <div className="draft-budget-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
              <span>
                Deckstärke: <strong className="mono">{draftCheck.totalPower} / {session.settings.draftMode.maxDeckPower}</strong>
              </span>
              <span>
                Karten: <strong className="mono">{draftCheck.totalCards}</strong> ({session.settings.draftMode.minCards}–{session.settings.draftMode.maxCards})
              </span>
            </div>
            <div className="budget-bar">
              <div
                className={`budget-fill ${draftCheck.totalPower > session.settings.draftMode.maxDeckPower ? 'over' : ''}`}
                style={{ width: `${powerPct}%` }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['all', 'time_bonus', 'powerup', 'curse'] as const).map((k) => (
              <button
                key={k}
                type="button"
                className={`btn btn-sm ${filterKind === k ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setFilterKind(k)}
              >
                {k === 'all' ? 'Alle' : k === 'time_bonus' ? 'Zeitboni' : k === 'powerup' ? 'Powerups' : 'Flüche'}
              </button>
            ))}
          </div>

          <div className="card-catalog-list">
            {visibleCatalog.map((card) => {
              const qty = draftCounts[card.id] || 0;
              const maxCopies = Math.max(1, card.copies ?? 1);
              return (
                <div key={card.id} className={`jetlag-card kind-${card.kind}`}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong>{card.name}</strong>
                      <span className="role-badge spectator mono">Wert {card.powerCost}</span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                      {card.description}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={qty <= 0}
                      onClick={() => adjustDraftCount(card.id, -1, maxCopies)}
                    >
                      -
                    </button>
                    <span className="mono" style={{ minWidth: 34, textAlign: 'center', fontWeight: 700 }}>
                      {qty}/{maxCopies}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={qty >= maxCopies}
                      onClick={() => adjustDraftCount(card.id, 1, maxCopies)}
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {!draftCheck.valid && (
            <div style={{ fontSize: '0.78rem', color: 'var(--brand-coral)' }}>
              {draftCheck.errors.join(' · ')}
            </div>
          )}

          <button
            type="button"
            className="btn btn-emerald"
            disabled={busy || !draftCheck.valid}
            onClick={handleSaveDraft}
          >
            {busy ? 'Speichere Deck...' : 'Gedraftetes Deck einreichen'}
          </button>
        </div>
      )}

      {/* Active Hand & Draw Pile */}
      <div className="section-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div className="section-title">
            <Layers size={16} />
            <span>Kartenhand ({deck?.hand.length ?? 0} / {session.settings.handLimit})</span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {(!deck || (deck.drawPile.length === 0 && deck.hand.length === 0 && deck.discardPile.length === 0)) && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={handleInitStandard}
              >
                Standard-Deck laden
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={() => onDrawCards(2, 1, standardPool)}
            >
              <Plus size={14} />
              <span>Ziehe 2, behalte 1</span>
            </button>
          </div>
        </div>

        <div className="stat-strip">
          <div className="stat-tile">
            <div className="stat-label">Nachziehstapel</div>
            <div className="stat-value">{deck?.drawPile.length ?? standardPool.length}</div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">Ablagestapel</div>
            <div className="stat-value">{deck?.discardPile.length ?? 0}</div>
          </div>
          <div className="stat-tile">
            <div className="stat-label">Mein Zeitbonus</div>
            <div className="stat-value" style={{ color: 'var(--brand-amber)' }}>
              +{deck?.earnedTimeBonusMinutes ?? 0} Min.
            </div>
          </div>
        </div>

        {deck?.pendingDraw && (
          <div className="pending-draw-box">
            <strong>
              Kartenauswahl: Wähle bis zu {deck.pendingDraw.keepCount} Karte(n) zum Behalten
            </strong>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 8 }}>
              {deck.pendingDraw.cards.map((card) => {
                const picked = selectedPending.includes(card.instanceId);
                return (
                  <button
                    key={card.instanceId}
                    type="button"
                    className={`patch-toggle ${picked ? 'selected' : ''}`}
                    onClick={() => togglePendingCard(card.instanceId, deck.pendingDraw!.keepCount)}
                  >
                    <strong>
                      {picked ? '✓ ' : ''}
                      {card.name}
                    </strong>
                    <span>{card.description}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="btn btn-emerald btn-sm"
              style={{ marginTop: 10 }}
              disabled={busy || selectedPending.length === 0}
              onClick={confirmKeepPending}
            >
              Auswahl auf Hand nehmen ({selectedPending.length}/{deck.pendingDraw.keepCount})
            </button>
          </div>
        )}

        {deck?.hand && deck.hand.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {deck.hand.map((card) => (
              <div key={card.instanceId} className={`jetlag-card kind-${card.kind}`}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong>{card.name}</strong>
                    <span className="role-badge spectator mono">
                      {card.kind === 'time_bonus' ? 'Zeitbonus' : card.kind === 'powerup' ? 'Powerup' : 'Fluch'}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {card.description}
                  </div>
                  {card.effectKey === 'duplicate' && deck.hand.length > 1 && (
                    <select
                      className="select"
                      style={{ marginTop: 6, padding: '4px 8px', fontSize: '0.78rem' }}
                      value={duplicateSourceId}
                      onChange={(e) => setDuplicateSourceId(e.target.value)}
                    >
                      <option value="">Zu duplizierende Handkarte wählen...</option>
                      {deck.hand
                        .filter((h) => h.instanceId !== card.instanceId)
                        .map((h) => (
                          <option key={h.instanceId} value={h.instanceId}>
                            {h.name}
                          </option>
                        ))}
                    </select>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() =>
                      onPlayCard({
                        instanceId: card.instanceId,
                        duplicateCardId: duplicateSourceId || undefined,
                      })
                    }
                  >
                    Spielen
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => onDiscardCards([card.instanceId])}
                    title="Abwerfen"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            Aktuell keine Karten auf der Hand. Durch beantwortete Fragen oder Ziehen füllt sich deine Hand.
          </span>
        )}
      </div>

      {/* Active Curses */}
      {deck?.activeCurses && deck.activeCurses.length > 0 && (
        <div className="section-box">
          <div className="section-title">
            <Flame size={16} color="#e63946" />
            <span>Aktive Flüche ({deck.activeCurses.length})</span>
          </div>
          {deck.activeCurses.map((curse) => {
            const minsLeft = Math.max(0, Math.ceil((curse.expiresAt - Date.now()) / 60000));
            return (
              <div key={curse.id} className="player-row">
                <div>
                  <strong>{curse.name}</strong>
                  <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)' }}>
                    {curse.description}
                  </div>
                </div>
                <span className="role-badge seeker mono">
                  <Timer size={12} style={{ marginRight: 3 }} />
                  {minsLeft} Min.
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
