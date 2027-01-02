import { useEffect, useRef, useState } from 'react';
import { useGameStore } from './store';
import './hud.css';

interface HUDProps {
  onLogout?: () => void;
  onHistory?: () => void;
  onLobby?: () => void;
  soundOn?: boolean;
  /** When set, the sound toggle is shown. */
  onSoundToggle?: () => void;
}

export function HUD({ onLogout, onHistory, onLobby, soundOn, onSoundToggle }: HUDProps) {
  const balance = useGameStore((s) => s.balance);
  const bet = useGameStore((s) => s.bet);
  const lines = useGameStore((s) => s.lines);
  const currency = useGameStore((s) => s.currency);
  const lastWinAmount = useGameStore((s) => s.lastWinAmount);
  const spinning = useGameStore((s) => s.spinning);
  const losingStreak = useGameStore((s) => s.losingStreak);
  const rewindInProgress = useGameStore((s) => s.rewindInProgress);
  const gameId = useGameStore((s) => s.gameId);
  const isTimeMachine = gameId === 'slot_time_rewind_001';

  const [displayBalance, setDisplayBalance] = useState(balance);
  const [displayWin, setDisplayWin] = useState(0);
  const [showNoWin, setShowNoWin] = useState(false);

  const prevBalanceRef = useRef(balance);
  const prevSpinningRef = useRef(spinning);

  const lineBet = lines > 0 ? bet / lines : 0;

  useEffect(() => {
    const from = prevBalanceRef.current;
    const to = balance;
    if (Math.abs(to - from) < 0.0001) return;

    prevBalanceRef.current = to;
    let frameId = 0;
    const start = performance.now();
    const duration = 420;

    const tick = (now: number) => {
      // A frame can be stamped slightly before `start`; never count from below zero.
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      const eased = 1 - (1 - t) ** 3;
      setDisplayBalance(from + (to - from) * eased);
      if (t < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        setDisplayBalance(to);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [balance]);

  useEffect(() => {
    if (lastWinAmount <= 0) {
      setDisplayWin(0);
      return;
    }

    let frameId = 0;
    const start = performance.now();
    const duration = 520;

    const tick = (now: number) => {
      // A frame can be stamped slightly before `start`; never count from below zero.
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      const eased = 1 - (1 - t) ** 3;
      setDisplayWin(lastWinAmount * eased);
      if (t < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        setDisplayWin(lastWinAmount);
      }
    };

    setDisplayWin(0);
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [lastWinAmount]);

  useEffect(() => {
    const wasSpinning = prevSpinningRef.current;
    prevSpinningRef.current = spinning;

    if (spinning) {
      setShowNoWin(false);
      return;
    }

    if (wasSpinning && lastWinAmount <= 0) {
      setShowNoWin(true);
      const timerId = window.setTimeout(() => setShowNoWin(false), 1300);
      return () => window.clearTimeout(timerId);
    }
  }, [spinning, lastWinAmount]);

  return (
    <div className="hud-root" aria-label="Slot machine status bar">
      <section
        className="hud-card hud-card-left"
        aria-label="Balance panel"
        data-testid="hud-balance"
      >
        <span className="hud-micro-label">Balance</span>
        <strong className="hud-value-main">
          {displayBalance.toFixed(2)} {currency}
        </strong>
        <span className="hud-subtext">Available now</span>
      </section>

      <section className="hud-center" aria-live="polite" aria-atomic="true">
        {lastWinAmount > 0 && (
          <div className="hud-win-badge" data-testid="hud-win-badge">
            <span className="hud-win-label">WIN</span>
            <strong className="hud-win-value">+{displayWin.toFixed(2)}</strong>
          </div>
        )}
        {showNoWin && (
          <div className="hud-nowin-badge" data-testid="hud-nowin-badge">
            NO WIN
          </div>
        )}
        {isTimeMachine && losingStreak > 0 && !rewindInProgress && (
          <div className="hud-streak-badge" data-testid="hud-streak">
            Streak: {losingStreak}/5
          </div>
        )}
      </section>

      <section className="hud-card hud-card-right" aria-label="Bet panel summary">
        <span className="hud-micro-label">Bet</span>
        <strong className="hud-value-main">
          {bet.toFixed(2)} {currency}
        </strong>
        <span className="hud-subtext">
          {lines} lines • {lineBet.toFixed(2)} / line
        </span>
        <div className="hud-actions">
          {onSoundToggle && (
            <button
              type="button"
              className="hud-action-btn"
              onClick={onSoundToggle}
              aria-label="Sound"
              aria-pressed={soundOn}
            >
              {soundOn ? '🔊' : '🔇'}
            </button>
          )}
          {onLobby && (
            <button
              type="button"
              className="hud-action-btn"
              onClick={onLobby}
              aria-label="Back to Lobby"
            >
              Lobby
            </button>
          )}
          {onHistory && (
            <button
              type="button"
              className="hud-action-btn"
              onClick={onHistory}
              aria-label="Game History"
            >
              History
            </button>
          )}
          {onLogout && (
            <button
              type="button"
              className="hud-action-btn hud-logout-btn"
              onClick={onLogout}
              aria-label="Logout"
            >
              Logout
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
