import { gsap } from 'gsap';
import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { ReelGridDebugState, ReelGridOptions } from './PixiReelGrid';
import { getActiveSymbolIds, normalizeSymbolId } from '../symbols';
import { NeonBackground } from './neonBackground';
import { NeonParticles } from './neonParticles';
import { COUNT_SHARE, COUNT_START, TIERS } from './neonTiers';
import {
  FRAME_MARGIN,
  GLASS_MARGIN,
  GLASS_RADIUS,
  GLOW_SCALE,
  bakeCabinet,
  bakeCoin,
  bakePlaceholder,
  bakeRays,
  bakeReelShade,
  bakeShine,
  bakeSpark,
  destroySymbolTextures,
  loadSymbolTextures,
  type SymbolTextures,
} from './neonTextures';

const REELS = 5;
const ROWS = 3;
const CELL = 168;
const STEP = CELL + 6;
const MACHINE_W = REELS * STEP - 6;
const SYMBOL_SIZE = 152;
/** Visible rows plus one above and two below, for wind-up and overshoot. */
const CELLS_PER_REEL = ROWS + 3;

const CRUISE = 24; // symbols per second
const BLUR_ABOVE = 11;
const OVERSHOOT = 1; // GSAP back.out strength, about 4% of the stopping distance
const SAFETY_MS = 5000;

const SCATTER = 'Scatter';
/** A third scatter completes the feature, so two on the board start the suspense. */
const SUSPENSE_SCATTERS = 2;
const SUSPENSE_SECONDS = 0.9;
const SUSPENSE_SPEED = 12; // slow enough to read the symbols
const TITLE = ['MEGA', 'FORTUNE'];

const LINE_COLORS = [0x22e6ff, 0xff2fb9, 0xffd24a, 0x7dff8a, 0xa06bff, 0xff8a3d];

export interface WinningLine {
  lineIndex: number;
  symbol: string;
  count: number;
  payout: number;
}

export interface SpinWin {
  amount: number;
  bet: number;
}

interface Cell {
  root: Container;
  body: Sprite;
  glow: Sprite;
  index: number;
  id: string;
}

interface Reel {
  view: Container;
  cells: Cell[];
  /** Position in symbols. Growing values move the strip down. */
  pos: number;
  velocity: number;
  mode: 'idle' | 'starting' | 'cruising' | 'stopping';
  strip: Map<number, string>;
  blurred: boolean;
  lastPos: number;
  speed: number;
}

function randomId(): string {
  const ids = getActiveSymbolIds();
  return ids[Math.floor(Math.random() * ids.length)]!;
}

/** Mega Fortune renderer. Outcomes always come from the server; this only animates them. */
export class NeonReelGrid {
  readonly app = new Application();
  turbo = false;

  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly background = new NeonBackground();
  private readonly machine = new Container();
  private readonly strips = new Container();
  private readonly lineLayer = new Graphics();
  private readonly sceneBack = new Container();
  private readonly scene = new Container();
  private readonly textures = new Map<string, SymbolTextures>();
  private readonly reels: Reel[] = [];
  private particles!: NeonParticles;
  private rays!: Texture;
  private readonly baked: Texture[] = [];
  private readonly cabinet = new Sprite();
  private readonly shade = new Sprite();
  private readonly stripMask = new Graphics();
  private readonly lane = new Graphics();
  private readonly sign = new Container();
  private readonly shine = new Container();
  private readonly shineMask = new Sprite();
  private readonly shineBand = new Sprite();
  /** Distance between rows. Portrait screens get taller reels. */
  private rowStep = 0;
  private idleTime = 0;
  private nextShine = 2;
  /** First reel that spins with suspense; REELS means none. */
  private suspenseFrom = REELS;

  private lineDefs: number[][] = [];
  private winningLines: WinningLine[] = [];
  private win: SpinWin = { amount: 0, bet: 0 };
  private lastMatrix: string[][] = [];
  private target: string[][] | null = null;
  private destroyed = false;
  private spinning = false;
  private presenting = false;
  private skipRequested = false;
  private startedAt = 0;
  private safetyTimer = 0;
  private stopCalls: gsap.core.Tween[] = [];
  private effects: gsap.core.Animation[] = [];

  static async create(canvas: HTMLCanvasElement, options: ReelGridOptions): Promise<NeonReelGrid> {
    const grid = new NeonReelGrid(options);
    await grid.app.init({
      canvas,
      width: options.width,
      height: options.height,
      background: 0x06051a,
      preference: 'webgl',
      resolution: Math.min(2, window.devicePixelRatio || 1),
      autoDensity: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    const ids = getActiveSymbolIds();
    ids.forEach((id) => grid.textures.set(id, bakePlaceholder(id)));
    grid.build();
    grid.setLineDefs(options.lineDefs ?? []);
    grid.setIdleSymbols(options.idleMatrix ?? []);
    ids.forEach((id) => void grid.loadSymbol(id));
    options.onAssetsReady?.();
    return grid;
  }

  /** The reels are playable at once; each image replaces its placeholder when it arrives. */
  private async loadSymbol(id: string): Promise<void> {
    try {
      const textures = await loadSymbolTextures(id);
      if (this.destroyed) {
        destroySymbolTextures(textures);
        return;
      }
      const placeholder = this.textures.get(id)!;
      this.textures.set(id, textures);
      for (const reel of this.reels) {
        for (const cell of reel.cells) {
          const shown = cell.body.texture;
          if (shown === placeholder.sharp || shown === placeholder.blurred) {
            this.paintCell(cell, reel.blurred);
          }
        }
      }
      destroySymbolTextures(placeholder);
    } catch (error) {
      console.warn(`Symbol image "${id}" did not load; keeping the placeholder.`, error);
    }
  }

  private constructor(private options: ReelGridOptions) {}

  // --- Public API (shared with ReelGrid) ---

  setLineDefs(lineDefs: number[][]): void {
    this.lineDefs = lineDefs.filter((line) => line.length === REELS);
  }

  setIdleSymbols(matrix: string[][]): void {
    this.lastMatrix = Array.from({ length: REELS }, (_, r) =>
      Array.from({ length: ROWS }, (_, row) => matrix[r]?.[row] ?? randomId())
    );
    this.reels.forEach((reel, r) => this.placeReel(reel, this.lastMatrix[r]!));
  }

  /** Start moving at once, before the server has answered. */
  startSpin(): void {
    if (this.spinning) return;
    this.clearPresentation();
    this.spinning = true;
    this.skipRequested = false;
    this.suspenseFrom = REELS;
    this.target = null;
    this.startedAt = performance.now();
    this.effects.push(gsap.to(this.background, { energy: 0.35, duration: 0.4 }));

    this.reels.forEach((reel, r) => {
      gsap.killTweensOf(reel);
      reel.mode = 'starting';
      reel.velocity = 0;
      const base = Math.round(reel.pos);
      reel.pos = base;
      const tl = gsap.timeline({ delay: this.turbo ? 0 : r * 0.045 });
      if (!this.reducedMotion && !this.turbo) {
        tl.to(reel, { pos: base - 0.22, duration: 0.13, ease: 'power2.out' });
      }
      tl.call(() => {
        reel.mode = 'cruising';
      });
      tl.to(reel, { velocity: CRUISE, duration: this.turbo ? 0.08 : 0.2, ease: 'power2.in' });
    });
  }

  /** The server's outcome: bring each reel to rest on it, left to right. */
  spinThenStop(matrix: string[][], lines: WinningLine[] = [], win?: SpinWin): void {
    this.startSpin();
    this.target = matrix.map((column) => [...column]);
    this.winningLines = lines
      .filter((line) => this.lineDefs[line.lineIndex])
      .sort((a, b) => b.payout - a.payout);
    this.win = win ?? { amount: 0, bet: 0 };

    const quick = this.turbo || this.skipRequested;
    const minSpin = quick ? 0.18 : this.reducedMotion ? 0.35 : 0.72;
    const elapsed = (performance.now() - this.startedAt) / 1000;
    const wait = Math.max(0, minSpin - elapsed);
    this.suspenseFrom = quick || this.reducedMotion ? REELS : this.findSuspense();
    this.reels.forEach((reel, r) => {
      if (r >= this.suspenseFrom) return; // started by the landing of the reel before it
      this.stopCalls.push(
        gsap.delayedCall(wait + r * (quick ? 0.035 : 0.17), () => this.stopReel(reel, r))
      );
    });
    window.clearTimeout(this.safetyTimer);
    // A stalled renderer must never leave the game stuck on "spinning".
    this.safetyTimer = window.setTimeout(
      () => this.forceFinish(),
      SAFETY_MS + (REELS - this.suspenseFrom) * 2000
    );
  }

  /** Tap to stop, or dismiss a running celebration. */
  skip(): void {
    if (!this.spinning) {
      if (this.presenting) this.endScene();
      return;
    }
    this.skipRequested = true;
    this.endSuspense();
    this.suspenseFrom = REELS;
    if (!this.target) return; // the reels stop quickly once the outcome arrives
    this.stopCalls.forEach((call) => call.kill());
    this.stopCalls = [];
    this.reels.forEach((reel, r) => {
      if (reel.mode !== 'idle' && reel.mode !== 'stopping') {
        this.stopCalls.push(gsap.delayedCall(r * 0.03, () => this.stopReel(reel, r)));
      }
    });
  }

  /** The request failed: settle on the symbols shown before the spin. */
  cancelSpin(): void {
    if (!this.spinning || this.target) return;
    this.killMotion();
    this.spinning = false;
    this.reels.forEach((reel, r) => this.placeReel(reel, this.lastMatrix[r]!));
    this.effects.push(gsap.to(this.background, { energy: 0, duration: 0.5 }));
  }

  resize(width: number, height: number, safeArea?: Partial<ReelGridOptions>): void {
    this.options = { ...this.options, ...safeArea, width, height };
    this.app.renderer.resize(width, height);
    this.layout();
  }

  debugState(): ReelGridDebugState {
    return {
      mode: this.spinning ? 'spinning' : this.presenting ? 'presenting_win' : 'idle',
      reduced_motion: this.reducedMotion,
      reels: this.reels.map((reel, index) => ({
        index,
        spinning: reel.mode === 'starting' || reel.mode === 'cruising',
        decelerating: reel.mode === 'stopping',
        bouncing: false,
        y: Math.round((reel.pos % 1) * this.rowStep * 100) / 100,
      })),
      winning_lines: this.winningLines.map((line) => line.lineIndex),
      has_target_matrix: this.target !== null,
      visible_symbols: this.reels.map((reel) => {
        const top = -Math.round(reel.pos);
        return [0, 1, 2].map((row) => reel.cells.find((c) => c.index === top + row)?.id ?? '');
      }),
    };
  }

  destroy(): void {
    this.destroyed = true;
    this.killMotion();
    this.clearPresentation();
    const baked = [...this.baked, this.cabinet.texture, this.shade.texture];
    this.app.destroy({ removeView: false }, { children: true });
    baked.forEach((texture) => texture.destroy(true));
    this.textures.forEach(destroySymbolTextures);
    this.textures.clear();
  }

  // --- Scene ---

  private build(): void {
    const spark = bakeSpark();
    const coin = bakeCoin();
    this.particles = new NeonParticles(spark, coin);
    this.rays = bakeRays();

    this.cabinet.position.set(-FRAME_MARGIN);
    this.strips.mask = this.stripMask;
    this.lane.blendMode = 'add';

    this.shineBand.texture = bakeShine();
    this.baked.push(spark, coin, this.rays, this.shineBand.texture);
    this.shineBand.anchor.set(0.5);
    this.shineBand.setSize(64, SYMBOL_SIZE * 1.6);
    this.shineBand.rotation = 0.4;
    this.shineMask.anchor.set(0.5);
    this.shine.addChild(this.shineMask, this.shineBand);
    this.shine.mask = this.shineMask;
    this.shine.visible = false;

    TITLE.forEach((word, i) => {
      const colour = i === 0 ? 0x22e6ff : 0xff2fb9;
      const text = this.makeText(word, 200, 0xffffff, colour);
      text.y = i * 176;
      this.sign.addChild(text);
    });

    for (let r = 0; r < REELS; r++) {
      const view = new Container();
      view.x = r * STEP + CELL / 2;
      const cells = Array.from({ length: CELLS_PER_REEL }, () => this.makeCell(view));
      this.strips.addChild(view);
      this.reels.push({
        view,
        cells,
        pos: 0,
        velocity: 0,
        mode: 'idle',
        strip: new Map(),
        blurred: false,
        lastPos: 0,
        speed: 0,
      });
    }

    this.machine.addChild(this.sign, this.cabinet, this.stripMask, this.strips);
    this.machine.addChild(this.shine, this.shade, this.lane, this.lineLayer);
    // Coins fly in front of the backdrop but behind the text.
    this.machine.addChild(this.sceneBack, this.particles.view, this.scene);
    this.app.stage.addChild(this.background.view, this.machine);
    this.layout();
    this.app.ticker.add((ticker) => this.tick(Math.min(0.05, ticker.deltaMS / 1000)));
  }

  private makeCell(parent: Container): Cell {
    const root = new Container();
    const glow = new Sprite();
    glow.anchor.set(0.5);
    glow.blendMode = 'add';
    const body = new Sprite();
    body.anchor.set(0.5);
    root.addChild(glow, body);
    parent.addChild(root);
    return { root, glow, body, index: Number.NaN, id: '' };
  }

  private layout(): void {
    const { width, height } = this.options;
    const top = this.options.safeTop ?? 0;
    const bottom = this.options.safeBottom ?? 0;
    const availableW = Math.max(1, width - (this.options.safeLeft ?? 0) * 2);
    const availableH = Math.max(1, height - top - bottom);
    // Leave room for the neon tube around the reels.
    const widthScale = Math.min(availableW / (MACHINE_W + 44), 1.5);
    const room = availableH / widthScale;
    // Steps of 12 avoid redrawing the cabinet on every pixel of a resize.
    const wanted = Math.floor((room * 0.62) / ROWS / 12) * 12;
    this.setRowStep(Math.min(STEP * 1.3, Math.max(STEP, wanted)));
    const scale = Math.min(widthScale, availableH / (this.machineH + 52));

    // Tall screens have spare room above the reels: hang the game's sign there.
    const spare = room - this.machineH - 52;
    this.sign.visible = spare > 200;
    const signScale = Math.min(1.2, spare / 620);
    const signH = this.sign.visible ? 400 * signScale : 0;
    this.sign.scale.set(signScale);
    this.sign.position.set(MACHINE_W / 2, -signH + 84 * signScale - 20);

    this.machine.scale.set(scale);
    this.machine.pivot.set(MACHINE_W / 2, this.machineH / 2);
    this.machine.position.set(width / 2, top + availableH / 2 + (signH * scale) / 2);
    this.background.resize(width, height);
  }

  private get machineH(): number {
    return ROWS * this.rowStep - 6;
  }

  private setRowStep(rowStep: number): void {
    if (rowStep === this.rowStep) return;
    this.rowStep = rowStep;
    const h = this.machineH;
    for (const [sprite, texture] of [
      [this.cabinet, bakeCabinet(MACHINE_W, h, REELS, CELL, STEP)],
      [this.shade, bakeReelShade(MACHINE_W, h)],
    ] as const) {
      const old = sprite.texture;
      sprite.texture = texture;
      if (old !== Texture.EMPTY) old.destroy(true);
    }
    this.cabinet.setSize(MACHINE_W + FRAME_MARGIN * 2, h + FRAME_MARGIN * 2);
    // The symbols and their shading must end on the same line, or a bright strip shows in a spin.
    const glassW = MACHINE_W + GLASS_MARGIN * 2;
    const glassH = h + GLASS_MARGIN * 2;
    this.shade.position.set(-GLASS_MARGIN);
    this.shade.setSize(glassW, glassH);
    this.stripMask
      .clear()
      .roundRect(-GLASS_MARGIN, -GLASS_MARGIN, glassW, glassH, GLASS_RADIUS)
      .fill(0xffffff);
    for (const reel of this.reels) {
      for (const cell of reel.cells) {
        if (!Number.isNaN(cell.index)) cell.root.y = this.cellY(cell.index + reel.pos);
      }
    }
  }

  private cellY(row: number): number {
    return row * this.rowStep + (this.rowStep - 6) / 2;
  }

  // --- Motion ---

  private tick(dt: number): void {
    if (!this.reducedMotion) this.background.update(dt);
    this.particles.update(dt);
    for (const reel of this.reels) {
      if (reel.mode === 'cruising') reel.pos += reel.velocity * dt;
      if (reel.mode !== 'idle') this.renderReel(reel, dt);
    }
    this.idleTime = this.spinning || this.presenting ? 0 : this.idleTime + dt;
    if (!this.reducedMotion) this.animateIdle();
  }

  /** A resting machine still breathes, and light passes over a symbol now and then. */
  private animateIdle(): void {
    const t = this.idleTime;
    if (t < 0.6) {
      this.nextShine = 1.6;
      return;
    }
    const strength = Math.min(1, t - 0.6);
    this.reels.forEach((reel, r) => {
      for (const cell of reel.cells) {
        const wave = Math.sin(t * 1.9 - r * 0.7 - cell.index * 0.6);
        cell.glow.alpha = 0.3 + 0.17 * wave * strength;
      }
    });
    if (t < this.nextShine) return;
    this.nextShine = t + 1.3 + Math.random();
    const r = Math.floor(Math.random() * REELS);
    const row = Math.floor(Math.random() * ROWS);
    const mask = this.textures.get(normalizeSymbolId(this.cellAt(r, row).id))?.mask;
    if (!mask || mask === Texture.EMPTY) return;
    this.shineMask.texture = mask;
    this.shineMask.setSize(SYMBOL_SIZE, SYMBOL_SIZE);
    this.shine.position.set(r * STEP + CELL / 2, this.cellY(row));
    this.shine.visible = true;
    this.effects = this.effects.filter((effect) => effect.isActive());
    this.effects.push(
      gsap.fromTo(
        this.shineBand,
        { x: -SYMBOL_SIZE * 0.8 },
        {
          x: SYMBOL_SIZE * 0.8,
          duration: 0.75,
          ease: 'sine.inOut',
          onComplete: () => {
            this.shine.visible = false;
          },
        }
      )
    );
  }

  private renderReel(reel: Reel, dt = 0): void {
    const speed = dt > 0 ? Math.abs(reel.pos - reel.lastPos) / dt : 0;
    reel.lastPos = reel.pos;
    // Decay instead of dropping at once, so one uneven frame cannot make the blur flicker.
    reel.speed = Math.max(speed, reel.speed * 0.7);
    const blurred = !this.reducedMotion && reel.speed > BLUR_ABOVE;
    const first = Math.floor(-reel.pos) - 1;

    for (let i = 0; i < CELLS_PER_REEL; i++) {
      const index = first + i;
      const cell = reel.cells[((index % CELLS_PER_REEL) + CELLS_PER_REEL) % CELLS_PER_REEL]!;
      if (cell.index !== index) {
        cell.index = index;
        cell.id = this.stripSymbol(reel, index);
        this.paintCell(cell, blurred);
      } else if (blurred !== reel.blurred) {
        this.paintCell(cell, blurred);
      }
      cell.root.y = this.cellY(index + reel.pos);
    }
    reel.blurred = blurred;
  }

  private stripSymbol(reel: Reel, index: number): string {
    let id = reel.strip.get(index);
    if (!id) {
      id = randomId();
      reel.strip.set(index, id);
    }
    return id;
  }

  private paintCell(cell: Cell, blurred: boolean): void {
    const t = this.textures.get(normalizeSymbolId(cell.id)) ?? this.textures.values().next().value!;
    const size = blurred ? SYMBOL_SIZE * GLOW_SCALE : SYMBOL_SIZE;
    cell.body.texture = blurred ? t.blurred : t.sharp;
    cell.body.setSize(size, size);
    cell.glow.texture = t.glow;
    cell.glow.setSize(SYMBOL_SIZE * GLOW_SCALE, SYMBOL_SIZE * GLOW_SCALE);
    cell.glow.alpha = blurred ? 0 : 0.3;
  }

  /** Show a column at rest, with the position reset so the strip stays small. */
  private placeReel(reel: Reel, column: string[]): void {
    gsap.killTweensOf(reel);
    reel.mode = 'idle';
    reel.velocity = 0;
    reel.pos = 0;
    reel.strip.clear();
    column.forEach((id, row) => reel.strip.set(row, id));
    reel.blurred = false;
    reel.lastPos = 0;
    reel.speed = 0;
    for (const cell of reel.cells) {
      cell.index = Number.NaN;
      cell.root.scale.set(1);
      cell.body.tint = 0xffffff;
    }
    this.renderReel(reel);
  }

  private stopReel(reel: Reel, r: number): void {
    const column = this.target?.[r];
    if (!column || reel.mode === 'stopping' || reel.mode === 'idle') return;
    const speed = r >= this.suspenseFrom ? Math.max(8, reel.velocity) : CRUISE;
    gsap.killTweensOf(reel);
    const quick = this.turbo || this.skipRequested;
    // Four symbols is the shortest stop that keeps the outcome above the visible window.
    const end = Math.ceil(reel.pos) + 4;
    column.forEach((id, row) => reel.strip.set(row - end, id));
    reel.mode = 'stopping';
    const distance = end - reel.pos;
    // back.out(s) starts with slope (s + 3), so this duration matches the cruising speed.
    const duration = ((distance * (OVERSHOOT + 3)) / speed) * (quick ? 0.6 : 1);
    const ease = this.reducedMotion ? 'power2.out' : `back.out(${OVERSHOOT})`;
    gsap.to(reel, {
      pos: end,
      duration,
      ease,
      onComplete: () => this.reelLanded(reel, column),
    });
    // The strip first reaches its target halfway through the curve: that is the impact.
    this.effects.push(gsap.delayedCall(duration * 0.5, () => this.impact(reel, r, end)));
  }

  private impact(reel: Reel, r: number, end: number): void {
    if (!this.spinning || !this.target) return;
    this.renderReel(reel); // after a slow frame the outcome may not be on the cells yet
    const here = this.target[r]!.filter((id) => id === SCATTER).length;
    const landed = this.target.slice(0, r + 1).flat();
    this.options.onReelStopped?.(r, here && landed.filter((id) => id === SCATTER).length);
    if (this.reducedMotion) return;
    this.endSuspense();
    if (r + 1 >= this.suspenseFrom && r + 1 < REELS) this.startSuspense(r + 1);
    for (const cell of reel.cells) {
      const row = cell.index + end;
      if (row >= 0 && row < ROWS && cell.id === SCATTER) {
        this.popScatter(reel, cell, r, row);
        continue;
      }
      this.effects.push(
        gsap.fromTo(
          cell.root.scale,
          { x: 1.07, y: 0.9 },
          { x: 1, y: 1, duration: 0.34, ease: 'back.out(3)' }
        ),
        gsap.fromTo(cell.glow, { alpha: 0.95 }, { alpha: 0.3, duration: 0.45 })
      );
    }
    this.particles.burst(r * STEP + CELL / 2, this.machineH - 4, LINE_COLORS[r % 5]!, 7, 260);
  }

  private popScatter(reel: Reel, cell: Cell, r: number, row: number): void {
    reel.view.addChild(cell.root);
    this.particles.burst(r * STEP + CELL / 2, this.cellY(row), 0x7df3ff, 26, 620);
    this.effects.push(
      gsap.fromTo(
        cell.root.scale,
        { x: 1.38, y: 1.38 },
        { x: 1, y: 1, duration: 0.7, ease: 'elastic.out(1, 0.45)' }
      ),
      gsap.fromTo(cell.glow, { alpha: 1 }, { alpha: 0.45, duration: 0.9 })
    );
  }

  /** The first reel that could land the deciding scatter. Uses only the real outcome. */
  private findSuspense(): number {
    let scatters = 0;
    for (let r = 0; r < REELS; r++) {
      if (scatters >= SUSPENSE_SCATTERS) return r;
      scatters += this.target![r]!.filter((id) => id === SCATTER).length;
    }
    return REELS;
  }

  private startSuspense(r: number): void {
    const reel = this.reels[r]!;
    const x = r * STEP;
    this.options.onSuspense?.(true);
    this.lane.clear();
    for (const [width, alpha] of [
      [30, 0.12],
      [14, 0.3],
      [5, 1],
    ] as const) {
      this.lane
        .roundRect(x - 2, -4, CELL + 4, this.machineH + 8, 18)
        .stroke({ width, color: 0xffd24a, alpha });
    }
    this.lane.roundRect(x, 0, CELL, this.machineH, 16).fill({ color: 0xffb52e, alpha: 0.12 });
    for (const other of this.reels.slice(0, r)) {
      for (const cell of other.cells) {
        cell.body.tint = cell.id === SCATTER ? 0xffffff : 0x5c5884;
      }
    }
    gsap.fromTo(
      this.lane,
      { alpha: 0.45 },
      { alpha: 1, duration: 0.16, yoyo: true, repeat: -1, ease: 'sine.inOut' }
    );
    gsap.to(this.background, { energy: 0.8, duration: 0.5, overwrite: true });
    gsap.killTweensOf(reel);
    reel.mode = 'cruising';
    gsap.to(reel, { velocity: SUSPENSE_SPEED, duration: SUSPENSE_SECONDS, ease: 'sine.in' });
    this.stopCalls.push(gsap.delayedCall(SUSPENSE_SECONDS, () => this.stopReel(reel, r)));
    for (let i = 0; i < 6; i++) {
      this.effects.push(
        gsap.delayedCall(i * 0.25, () => {
          this.particles.burst(x + (i % 2) * CELL, this.machineH, 0xffd24a, 6, 520);
        })
      );
    }
  }

  private endSuspense(): void {
    gsap.killTweensOf(this.lane);
    this.lane.clear();
    this.options.onSuspense?.(false);
    for (const reel of this.reels) {
      for (const cell of reel.cells) cell.body.tint = 0xffffff;
    }
  }

  private reelLanded(reel: Reel, column: string[]): void {
    this.settleReel(reel, column);
    if (this.reels.every((other) => other.mode === 'idle')) this.finish();
  }

  /** Move the strip origin back to zero without repainting, so landing effects keep running. */
  private settleReel(reel: Reel, column: string[]): void {
    reel.speed = 0;
    this.renderReel(reel);
    const shift = reel.pos;
    const cells = [...reel.cells];
    for (const cell of cells) {
      cell.index += shift;
      reel.cells[((cell.index % CELLS_PER_REEL) + CELLS_PER_REEL) % CELLS_PER_REEL] = cell;
    }
    reel.strip = new Map(cells.map((cell) => [cell.index, cell.id]));
    column.forEach((id, row) => reel.strip.set(row, id));
    reel.mode = 'idle';
    reel.velocity = 0;
    reel.pos = 0;
    this.renderReel(reel);
  }

  private forceFinish(): void {
    if (!this.spinning || !this.target) return;
    this.killMotion();
    this.reels.forEach((reel, r) => this.placeReel(reel, this.target![r]!));
    this.finish();
  }

  private finish(): void {
    if (!this.spinning || !this.target) return;
    window.clearTimeout(this.safetyTimer);
    this.stopCalls = [];
    this.spinning = false;
    this.endSuspense();
    this.lastMatrix = this.target;
    this.effects.push(gsap.to(this.background, { energy: 0, duration: 0.8 }));
    this.options.onAllStopped?.();
    this.presentWin();
  }

  private killMotion(): void {
    window.clearTimeout(this.safetyTimer);
    this.stopCalls.forEach((call) => call.kill());
    this.stopCalls = [];
    this.endSuspense();
    this.reels.forEach((reel) => gsap.killTweensOf(reel));
  }

  // --- Wins ---

  private cellAt(r: number, row: number): Cell {
    return this.reels[r]!.cells.find((cell) => cell.index === row)!;
  }

  private presentWin(): void {
    const lines = this.winningLines;
    if (lines.length === 0 && this.win.amount <= 0) return;
    this.presenting = true;

    const winners = new Set<Cell>();
    for (const line of lines) {
      const rows = this.lineDefs[line.lineIndex]!;
      for (let r = 0; r < Math.min(line.count, REELS); r++) winners.add(this.cellAt(r, rows[r]!));
    }
    if (winners.size > 0) this.highlight(winners);

    const tier = TIERS.find((t) => this.win.bet > 0 && this.win.amount / this.win.bet >= t.min);
    if (tier) this.playScene(tier);

    if (lines.length === 0) return;
    // Show each line in turn until the next spin.
    const cycle = gsap.timeline({ repeat: this.reducedMotion ? 0 : -1 });
    lines.slice(0, 8).forEach((line, i) => {
      const progress = { value: this.reducedMotion ? 1 : 0, alpha: 1 };
      const draw = () => this.drawLine(line, LINE_COLORS[i % 6]!, progress.value, progress.alpha);
      cycle.set(progress, { value: this.reducedMotion ? 1 : 0, alpha: 1 });
      cycle.to(progress, { value: 1, duration: 0.38, ease: 'power2.out', onUpdate: draw });
      cycle.to(progress, { alpha: 0, duration: 0.3, delay: 0.75, onUpdate: draw });
    });
    this.effects.push(cycle);
  }

  private highlight(winners: Set<Cell>): void {
    for (const [r, reel] of this.reels.entries()) {
      for (const cell of reel.cells) {
        gsap.killTweensOf([cell.glow, cell.root.scale]);
        cell.root.scale.set(1);
        if (!winners.has(cell)) {
          cell.body.tint = 0x4a4670;
          cell.glow.alpha = 0.05;
          continue;
        }
        reel.view.addChild(cell.root); // winners draw over their neighbours
        if (this.reducedMotion) {
          cell.glow.alpha = 0.9;
          continue;
        }
        this.particles.burst(r * STEP + CELL / 2, cell.root.y, 0xffe9a8, 9, 380);
        this.effects.push(
          gsap.fromTo(
            cell.root.scale,
            { x: 1, y: 1 },
            {
              x: 1.1,
              y: 1.1,
              duration: 0.5,
              delay: r * 0.06,
              ease: 'sine.inOut',
              yoyo: true,
              repeat: -1,
            }
          ),
          gsap.fromTo(
            cell.glow,
            { alpha: 0.45 },
            { alpha: 1, duration: 0.5, delay: r * 0.06, yoyo: true, repeat: -1 }
          )
        );
      }
    }
  }

  private drawLine(line: WinningLine, color: number, progress: number, alpha: number): void {
    const rows = this.lineDefs[line.lineIndex]!;
    const points = rows.map((row, r) => ({ x: r * STEP + CELL / 2, y: this.cellY(row) }));
    points.unshift({ x: -6, y: points[0]!.y });
    points.push({ x: MACHINE_W + 6, y: points[points.length - 1]!.y });

    const g = this.lineLayer.clear();
    const passes: Array<[number, number, number]> = [
      [26, 0.12, color],
      [13, 0.3, color],
      [5, 1, color],
      [2, 1, 0xffffff],
    ];
    const reach = progress * (points.length - 1);
    for (const [width, strength, tint] of passes) {
      g.moveTo(points[0]!.x, points[0]!.y);
      for (let i = 1; i < points.length && i - 1 < reach; i++) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const part = Math.min(1, reach - (i - 1));
        g.lineTo(a.x + (b.x - a.x) * part, a.y + (b.y - a.y) * part);
      }
      g.stroke({ width, color: tint, alpha: strength * alpha, cap: 'round', join: 'round' });
    }
  }

  private playScene(tier: (typeof TIERS)[number]): void {
    const cx = MACHINE_W / 2;
    const cy = this.machineH / 2;
    const big = tier.min >= 8;
    const calm = this.reducedMotion;

    const dim = new Graphics()
      .rect(-3000, -3000, 6000 + MACHINE_W, 6000 + this.machineH)
      .fill({ color: 0x04020f, alpha: big ? 0.72 : 0.42 });
    const rays = new Sprite(this.rays);
    rays.anchor.set(0.5);
    rays.position.set(cx, cy);
    rays.tint = tier.color;
    rays.blendMode = 'add';
    rays.alpha = big ? 0.5 : 0.24;
    rays.scale.set(big ? 1.5 : 1);

    const title = this.makeText(tier.label, big ? 150 : 104, 0xffffff, tier.color);
    title.position.set(cx, cy - (big ? 74 : 52));
    const amount = this.makeText('0.00', big ? 128 : 88, 0xffe9a8, 0xf09a1a);
    amount.position.set(cx, cy + (big ? 66 : 44));
    this.sceneBack.addChild(dim, rays);
    this.scene.addChild(title, amount);
    this.sceneBack.alpha = this.scene.alpha = 1;

    const counter = { value: calm ? this.win.amount : 0 };
    const show = () => {
      amount.text = counter.value.toFixed(2);
    };
    show();
    const tl = gsap.timeline({ onComplete: () => this.endScene() });
    tl.from([dim, rays], { alpha: 0, duration: 0.25 }, 0);
    if (!calm) {
      tl.from(title.scale, { x: 0.2, y: 0.2, duration: 0.75, ease: 'elastic.out(1, 0.55)' }, 0.05);
      tl.from(amount.scale, { x: 0, y: 0, duration: 0.45, ease: 'back.out(2)' }, 0.2);
      tl.to(rays, { rotation: 1.1, duration: tier.seconds, ease: 'none' }, 0);
      tl.to(
        counter,
        {
          value: this.win.amount,
          duration: tier.seconds * COUNT_SHARE,
          ease: 'power1.out',
          onUpdate: show,
        },
        COUNT_START
      );
      tl.to(amount.scale, { x: 1.16, y: 1.16, duration: 0.14, yoyo: true, repeat: 1 }, '>');
      const waves = big ? 6 : 2;
      for (let i = 0; i < waves; i++) {
        const x = cx + (i % 2 ? 1 : -1) * MACHINE_W * 0.28;
        tl.call(
          () =>
            this.particles.coins(
              x,
              this.machineH,
              Math.round(tier.coins / waves),
              big ? 1250 : 950
            ),
          [],
          0.1 + i * 0.28
        );
      }
      if (big) {
        tl.fromTo(
          this.machine.pivot,
          { x: cx - 9 },
          { x: cx, duration: 0.5, ease: 'elastic.out(1.4, 0.16)' },
          0.05
        );
        tl.to(this.background, { energy: 1, duration: 0.5, overwrite: true }, 0);
      }
    }
    tl.to([this.scene, this.sceneBack], { alpha: 0, duration: 0.35 }, tier.seconds);
    this.sceneTimeline = tl;
  }

  private sceneTimeline: gsap.core.Timeline | null = null;

  private makeText(text: string, fontSize: number, fill: number, glow: number): Text {
    const label = new Text({
      text,
      style: {
        fontFamily: '"Bebas Neue", "Rajdhani", sans-serif',
        fontSize,
        fill,
        letterSpacing: 4,
        padding: 48,
        stroke: { color: 0x14062e, width: 10, join: 'round' },
        dropShadow: { color: glow, blur: 26, distance: 0, alpha: 1 },
      },
    });
    label.anchor.set(0.5);
    return label;
  }

  private endScene(): void {
    if (this.sceneTimeline) this.options.onSceneEnd?.();
    this.sceneTimeline?.kill();
    this.sceneTimeline = null;
    for (const layer of [this.scene, this.sceneBack]) {
      layer.removeChildren().forEach((child) => child.destroy());
    }
    this.machine.pivot.x = MACHINE_W / 2;
    gsap.to(this.background, { energy: 0, duration: 0.6, overwrite: true });
  }

  private clearPresentation(): void {
    this.effects.forEach((effect) => effect.kill());
    this.effects = [];
    this.endScene();
    this.presenting = false;
    this.lineLayer.clear();
    this.shine.visible = false;
    this.particles?.clear();
    for (const reel of this.reels) {
      for (const cell of reel.cells) {
        cell.root.scale.set(1);
        cell.body.tint = 0xffffff;
        cell.glow.alpha = 0.3;
      }
    }
  }
}
