import { useEffect, useState } from 'react';
import { Clock, Compass, Copy, Check, Shield, Users } from 'lucide-react';
import type { GameSession, SessionPlayer } from '../core/types/game';

interface HeaderBarProps {
  session: GameSession | null;
  currentPlayer: SessionPlayer | null;
  rulesetName: string;
}

const STATUS_LABELS: Record<GameSession['status'], string> = {
  lobby: 'Lobby',
  drafting: 'Deck-Draft',
  hiding: 'Versteckphase',
  seeking: 'Suchphase',
  finished: 'Beendet',
};

function formatCountdown(msRemaining: number): string {
  if (msRemaining <= 0) return '00:00';
  const totalSec = Math.floor(msRemaining / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function HeaderBar({ session, currentPlayer, rulesetName }: HeaderBarProps) {
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const copyInvite = async () => {
    if (!session) return;
    const url = new URL(window.location.href);
    url.searchParams.set('join', session.joinCode);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  let timerText = 'Bereit';
  if (session?.status === 'hiding' && session.hidingEndsAt) {
    timerText = `Verstecken: ${formatCountdown(session.hidingEndsAt - now)}`;
  } else if (session?.status === 'seeking' && session.seekingStartedAt) {
    timerText = `Suche: ${formatCountdown(now - session.seekingStartedAt)}`;
  }

  return (
    <header className="topbar">
      <div className="topbar-brand">
        <div className="brand-mark" aria-hidden="true">
          <Compass size={20} />
        </div>
        <div>
          <h1 className="topbar-title">
            {session ? session.name : 'Jet Lag — Hide & Seek Einsatzzentrale'}
          </h1>
          <div className="topbar-subtitle">
            {session
              ? `${session.region.name} · ${rulesetName} · ${session.activePatchIds.length} Patches`
              : 'Live-Kartenoverlay, Fahrplan-Reichweite, Kartendeck & Plugin-System'}
          </div>
        </div>
      </div>

      {session ? (
        <div className="topbar-metrics">
          <span className={`status-pill ${session.status}`}>
            {STATUS_LABELS[session.status]}
          </span>

          <div className="metric-chip mono">
            <Clock size={15} />
            <span>{timerText}</span>
          </div>

          <div className="metric-chip mono">
            <span>+{session.timeBonusMinutes} Min. Bonus</span>
          </div>

          <div className="metric-chip">
            <Users size={15} />
            <span>{session.players.length} Spieler</span>
            {currentPlayer && (
              <strong className="mono">
                ({currentPlayer.role === 'hider' ? 'Verstecker' : currentPlayer.role === 'seeker' ? 'Sucher' : 'Zuschauer'})
              </strong>
            )}
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm mono"
            onClick={copyInvite}
            title="Einladungslink mit Raumcode kopieren"
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span>Code: {session.joinCode}</span>
          </button>
        </div>
      ) : (
        <div className="topbar-metrics">
          <div className="metric-chip">
            <Shield size={15} />
            <span>Neuen Raum hosten oder per Einladungs-Code beitreten</span>
          </div>
        </div>
      )}
    </header>
  );
}
