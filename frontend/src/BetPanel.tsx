import { useMemo, useRef } from 'react';
import { useGameStore } from './store';
import './betPanel.css';

export function BetPanel({
  onSpin,
  spinDisabled = false,
  onInfoClick,
  onStop,
  turbo = false,
  onTurboChange,
}: {
  onSpin: () => void;
  spinDisabled?: boolean;
  onInfoClick?: () => void;
  /** When set, the spin button stops the reels early during a spin. */
  onStop?: () => void;
  turbo?: boolean;
  /** When set, the turbo toggle is shown. */
  onTurboChange?: (turbo: boolean) => void;
}) {
  const bet = useGameStore((s) => s.bet);
  const setBet = useGameStore((s) => s.setBet);
  const lines = useGameStore((s) => s.lines);
  const setLines = useGameStore((s) => s.setLines);
  const betLevels = useGameStore((s) => s.betLevels);
  const minLines = useGameStore((s) => s.minLines);
  const maxLines = useGameStore((s) => s.maxLines);
  const spinning = useGameStore((s) => s.spinning);
  const balance = useGameStore((s) => s.balance);
  const currency = useGameStore((s) => s.currency);

  const idx = betLevels.indexOf(bet);
  const canDecrease = idx > 0;
  const canIncrease = idx >= 0 && idx < betLevels.length - 1;
  const canLineDecrease = lines > minLines;
  const canLineIncrease = lines < maxLines;
  const canSpin = !spinning && balance >= bet && !spinDisabled;

  const canStop = spinning && onStop !== undefined;

  // The button changes meaning while it is held. A press keeps the meaning it started with,
  // so holding STOP until the reels land never places a bet.
  // Do not clear it on blur: the browser blurs the button when the cooldown disables it.
  const action = canStop ? 'stop' : canSpin ? 'spin' : 'none';
  const pressedRef = useRef<typeof action | null>(null);
  const handleClick = () => {
    const pressed = pressedRef.current ?? action; // null: a click without a press
    pressedRef.current = null;
    if (pressed !== action) return;
    if (action === 'stop') onStop?.();
    else if (action === 'spin') onSpin();
  };

  const lineBet = lines > 0 ? bet / lines : 0;
  const balanceAfter = Math.max(0, balance - bet);

  const quickBetLevels = useMemo(() => {
    if (betLevels.length <= 4) return [...betLevels];
    const first = betLevels[0]!;
    const quarter = betLevels[Math.floor(betLevels.length * 0.33)]!;
    const half = betLevels[Math.floor(betLevels.length * 0.66)]!;
    const last = betLevels[betLevels.length - 1]!;
    return Array.from(new Set([first, quarter, half, last]));
  }, [betLevels]);

  return (
    <section className="bet-panel" aria-label="Bet controls">
      <div className="bet-main-grid">
        <button
          type="button"
          className="bet-info-btn"
          aria-label="Open paytable"
          onClick={onInfoClick}
        >
          <span className="bet-info-icon">i</span>
        </button>

        <div className="bet-segment">
          <span className="bet-segment-label">Total Bet</span>
          <div className="bet-adjust-row">
            <button
              type="button"
              onClick={() => canDecrease && setBet(betLevels[idx - 1]!)}
              disabled={!canDecrease || spinning}
              className="bet-adjust"
              aria-label="Decrease bet"
            >
              −
            </button>
            <strong className="bet-value">{bet.toFixed(2)}</strong>
            <button
              type="button"
              onClick={() => canIncrease && setBet(betLevels[idx + 1]!)}
              disabled={!canIncrease || spinning}
              className="bet-adjust"
              aria-label="Increase bet"
            >
              +
            </button>
          </div>
          <span className="bet-meta">Line bet: {lineBet.toFixed(2)}</span>
        </div>

        <div className="bet-segment">
          <span className="bet-segment-label">Lines</span>
          <div className="bet-adjust-row">
            <button
              type="button"
              onClick={() => canLineDecrease && setLines(lines - 1)}
              disabled={!canLineDecrease || spinning}
              className="bet-adjust"
              aria-label="Decrease lines"
            >
              −
            </button>
            <strong className="bet-value">{lines}</strong>
            <button
              type="button"
              onClick={() => canLineIncrease && setLines(lines + 1)}
              disabled={!canLineIncrease || spinning}
              className="bet-adjust"
              aria-label="Increase lines"
            >
              +
            </button>
          </div>
          <span className="bet-meta">
            Range: {minLines}–{maxLines}
          </span>
        </div>

        {onTurboChange && (
          <button
            type="button"
            className="bet-turbo-btn"
            aria-label="Turbo mode"
            aria-pressed={turbo}
            onClick={() => onTurboChange(!turbo)}
          >
            ⚡
          </button>
        )}

        <div className="bet-spin-wrap">
          <button
            type="button"
            onPointerDown={() => {
              pressedRef.current = action;
            }}
            onKeyDown={(event) => {
              if (!event.repeat) pressedRef.current = action;
              // A held Enter would click again and again.
              else if (event.key === 'Enter') event.preventDefault();
            }}
            onClick={handleClick}
            disabled={!canSpin && !canStop}
            className={`spin-button ${canSpin ? 'spin-button-ready' : ''} ${canStop ? 'spin-button-stop' : ''}`}
            aria-label={canStop ? 'Stop reels' : 'Spin reels'}
          >
            {canStop ? 'STOP' : spinning ? 'SPINNING…' : 'SPIN'}
          </button>
          <span className="bet-after">
            After spin: {balanceAfter.toFixed(2)} {currency}
          </span>
        </div>
      </div>

      <div className="bet-quick-row" aria-label="Quick bet presets">
        {quickBetLevels.map((value) => {
          const isActive = Math.abs(value - bet) < 0.0001;
          return (
            <button
              key={value}
              type="button"
              disabled={spinning}
              className={`bet-quick ${isActive ? 'bet-quick-active' : ''}`}
              onClick={() => setBet(value)}
              aria-pressed={isActive}
            >
              {value.toFixed(2)}
            </button>
          );
        })}
      </div>
    </section>
  );
}
