import { useRef, useEffect, useMemo, useState, type MutableRefObject } from 'react';
import { ReelGrid } from './reel/PixiReelGrid';
import { NeonReelGrid } from './reel/NeonReelGrid';
import { useGameStore } from './store';

interface SlotCanvasProps {
  width: number;
  height: number;
  onAllReelsStopped?: () => void;
  /** Spins must wait for this: the renderer cannot show an outcome before it is ready. */
  onReadyChange?: (ready: boolean) => void;
  /** Use the neon renderer. The space taken by the bars is measured by the page. */
  neon?: { safeTop: number; safeBottom: number; turbo: boolean };
  onReelStopped?: (reel: number, scatters?: number) => void;
  onSuspense?: (active: boolean) => void;
  onSceneEnd?: () => void;
  /** Receives the function that stops the reels early or ends a celebration. */
  skipRef?: MutableRefObject<(() => void) | null>;
}

declare global {
  interface Window {
    render_game_to_text?: () => string;
    advanceTime?: (ms: number) => Promise<void>;
  }
}

export function SlotCanvas({
  width,
  height,
  onAllReelsStopped,
  onReadyChange,
  neon,
  onReelStopped,
  onSuspense,
  onSceneEnd,
  skipRef,
}: SlotCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gridRef = useRef<ReelGrid | NeonReelGrid | null>(null);
  const [pixiError, setPixiError] = useState<string | null>(null);
  const [gridReady, setGridReady] = useState(false);
  const [symbolsReady, setSymbolsReady] = useState(false);
  const [announcement, setAnnouncement] = useState('Slot machine ready.');

  const config = useGameStore((s) => s.config);
  const idleMatrix = useGameStore((s) => s.idleMatrix);
  const lastOutcome = useGameStore((s) => s.lastOutcome);
  const spinning = useGameStore((s) => s.spinning);
  const balance = useGameStore((s) => s.balance);
  const bet = useGameStore((s) => s.bet);
  const lines = useGameStore((s) => s.lines);
  const currency = useGameStore((s) => s.currency);
  const lineDefs = useMemo(() => config?.line_defs ?? [], [config?.line_defs]);

  const isNeon = neon !== undefined;
  const neonTop = neon?.safeTop ?? 0;
  const neonBottom = neon?.safeBottom ?? 0;
  const safeArea = useMemo(() => {
    if (isNeon) {
      return { safeTop: neonTop, safeBottom: neonBottom, safeLeft: 8, safeRight: 8 };
    }
    const safeTop = Math.round(Math.min(120, Math.max(72, height * 0.13)));
    const safeBottom = Math.round(Math.min(210, Math.max(130, height * 0.22)));
    const side = Math.round(Math.min(36, Math.max(14, width * 0.03)));
    return { safeTop, safeBottom, safeLeft: side, safeRight: side };
  }, [width, height, isNeon, neonTop, neonBottom]);

  // The renderer is created once; it always reads the newest callbacks and size from here.
  const latestRef = useRef({
    onAllReelsStopped,
    onReelStopped,
    onSuspense,
    onSceneEnd,
    resize: () => {},
  });
  useEffect(() => {
    latestRef.current = {
      onAllReelsStopped,
      onReelStopped,
      onSuspense,
      onSceneEnd,
      resize: () => {
        gridRef.current?.setLineDefs(lineDefs);
        gridRef.current?.resize(width, height, safeArea);
      },
    };
  }, [width, height, lineDefs, safeArea, onAllReelsStopped, onReelStopped, onSuspense, onSceneEnd]);

  const creatingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width < 1 || height < 1) return;

    if (gridRef.current) {
      latestRef.current.resize();
      return;
    }
    // A second renderer on the same canvas would kill the first one's WebGL context,
    // so a resize during loading waits and is applied when the renderer is ready.
    if (creatingRef.current) return;
    creatingRef.current = true;

    const Renderer = isNeon ? NeonReelGrid : ReelGrid;
    Renderer.create(canvas, {
      width,
      height,
      lineDefs,
      idleMatrix: idleMatrix ?? undefined,
      ...safeArea,
      onAllStopped: () => latestRef.current.onAllReelsStopped?.(),
      onReelStopped: (reel, scatters) => latestRef.current.onReelStopped?.(reel, scatters),
      onSuspense: (active) => latestRef.current.onSuspense?.(active),
      onSceneEnd: () => latestRef.current.onSceneEnd?.(),
      onAssetsReady: () => {
        if (mountedRef.current) setSymbolsReady(true);
      },
    })
      .then((grid) => {
        if (!mountedRef.current) {
          grid.destroy();
          return;
        }
        gridRef.current = grid;
        latestRef.current.resize();
        setGridReady(true);
        setPixiError(null);
      })
      .catch((error) => {
        if (mountedRef.current) {
          setPixiError(error?.message ?? 'Failed to initialize reel renderer.');
        }
      })
      .finally(() => {
        creatingRef.current = false;
      });
  }, [width, height, lineDefs, safeArea, idleMatrix, isNeon]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      gridRef.current?.destroy();
      gridRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!gridReady) return;
    onReadyChange?.(true);
    return () => onReadyChange?.(false);
  }, [gridReady, onReadyChange]);

  const turbo = neon?.turbo ?? false;
  useEffect(() => {
    const grid = gridRef.current;
    if (!(grid instanceof NeonReelGrid)) return;
    grid.turbo = turbo;
    if (skipRef) skipRef.current = () => grid.skip();
  }, [turbo, gridReady, skipRef]);

  // Neon reels move on click; they settle again if the request fails.
  useEffect(() => {
    const grid = gridRef.current;
    if (!(grid instanceof NeonReelGrid)) return;
    if (spinning) grid.startSpin();
    else grid.cancelSpin();
  }, [spinning, gridReady]);

  useEffect(() => {
    if (!lastOutcome || !spinning) return;

    const winningLines = (lastOutcome.win?.breakdown ?? [])
      .filter(
        (
          item
        ): item is {
          type: 'line';
          line_index: number;
          symbol: string;
          count: number;
          payout: number;
        } => item.type === 'line' && typeof item.line_index === 'number'
      )
      .map((item) => ({
        lineIndex: item.line_index,
        symbol: item.symbol,
        count: item.count,
        payout: item.payout,
      }));

    const grid = gridRef.current;
    if (grid instanceof NeonReelGrid) {
      grid.spinThenStop(lastOutcome.reel_matrix, winningLines, {
        amount: lastOutcome.win.amount,
        bet: useGameStore.getState().bet,
      });
    } else {
      grid?.spinThenStop(lastOutcome.reel_matrix, winningLines);
    }
  }, [lastOutcome, spinning, gridReady]);

  useEffect(() => {
    if (!lastOutcome) return;
    if (lastOutcome.win.amount > 0) {
      setAnnouncement(
        `Spin complete. Payout ${lastOutcome.win.amount.toFixed(2)} ${lastOutcome.win.currency}.`
      );
      return;
    }
    setAnnouncement('Spin complete. No win.');
  }, [lastOutcome]);

  const ariaLabel = useMemo(() => {
    if (!lastOutcome) return 'Slot reels animation area.';
    const cols = lastOutcome.reel_matrix
      .map((reel, idx) => `Reel ${idx + 1}: ${reel.join(', ')}`)
      .join('. ');
    return `${cols}.`;
  }, [lastOutcome]);

  useEffect(() => {
    const previousRenderer = window.render_game_to_text;
    const previousAdvance = window.advanceTime;

    window.render_game_to_text = () => {
      const payload = {
        coordinate_system: 'origin top-left; x right; y down',
        machine: { reels: 5, rows: 3 },
        spin: {
          spinning,
          balance,
          bet,
          lines,
          currency,
          last_win_amount: lastOutcome?.win.amount ?? 0,
        },
        outcome: lastOutcome
          ? {
              reel_matrix: lastOutcome.reel_matrix,
              win: lastOutcome.win,
            }
          : null,
        reel_debug: gridRef.current?.debugState() ?? null,
      };
      return JSON.stringify(payload);
    };

    if (typeof window.advanceTime !== 'function') {
      window.advanceTime = async (ms: number) => {
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, Math.max(0, ms));
        });
      };
    }

    return () => {
      if (previousRenderer) {
        window.render_game_to_text = previousRenderer;
      } else {
        delete window.render_game_to_text;
      }

      if (previousAdvance) {
        window.advanceTime = previousAdvance;
      } else {
        delete window.advanceTime;
      }
    };
  }, [spinning, balance, bet, lines, currency, lastOutcome]);

  if (pixiError) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          padding: 24,
          color: '#fee2e2',
          background: '#130b0f',
          borderRadius: 16,
        }}
      >
        {pixiError}
      </div>
    );
  }

  return (
    <div className="slot-canvas-shell">
      <canvas
        ref={canvasRef}
        width={width}
        height={height}
        onPointerDown={() => skipRef?.current?.()}
        role="img"
        aria-label={ariaLabel}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          opacity: gridReady && symbolsReady ? 1 : 0,
        }}
      />
      {(!gridReady || !symbolsReady) && !pixiError && (
        <div className="slot-canvas-loading" role="status" aria-live="polite">
          Loading symbols...
        </div>
      )}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </div>
  );
}
