import { synthReelStop, synthSpin, synthSuspense, synthWin } from './neonSynth';
import { COUNT_SHARE, COUNT_START, TIERS } from './reel/neonTiers';

/** Sounds for the neon slot. Files live in public/sounds/neon; loudness is already balanced. */

const MUTE_KEY = 'slotsone-neon-muted';
const WAV = ['click', 'stop1', 'stop2', 'stop3', 'stop4', 'stop5', 'reel_loop', 'count_loop'];
const MP3 = [
  ...['spin', 'riser', 'coins', 'win_small', 'win_nice', 'win_big', 'win_mega', 'win_ultra'],
  ...['scatter1', 'scatter2', 'scatter3', 'scatter4', 'scatter5'],
];

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = readMuted();
let loading: Promise<unknown> | null = null;
const buffers = new Map<string, AudioBuffer>();

function readMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(next: boolean): void {
  muted = next;
  if (ctx && master) master.gain.setTargetAtTime(next ? 0 : 1, ctx.currentTime, 0.015);
  if (!next) preloadNeonSounds();
  try {
    window.localStorage.setItem(MUTE_KEY, next ? '1' : '0');
  } catch {
    // Private browsing: the choice lasts until the page closes.
  }
}

/** Load every file once. A file that fails is skipped, and its synthesised version plays. */
export function preloadNeonSounds(): void {
  if (muted || loading || typeof window.OfflineAudioContext === 'undefined') return;
  // Decoding offline works before the first tap, when a real AudioContext is not allowed yet.
  const decoder = new OfflineAudioContext(1, 1, 48000);
  const files = [...WAV.map((n) => [n, 'wav']), ...MP3.map((n) => [n, 'mp3'])];
  loading = Promise.all(
    files.map(async ([name, type]) => {
      try {
        const response = await fetch(`/sounds/neon/${name}.${type}`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        buffers.set(name!, await decoder.decodeAudioData(await response.arrayBuffer()));
      } catch (error) {
        console.warn(`Sound "${name}" did not load; using the synthesised version.`, error);
      }
    })
  );
}

export function output(): { ctx: AudioContext; out: GainNode } | null {
  if (muted || typeof window.AudioContext === 'undefined') return null;
  if (!ctx || !master) {
    ctx = new window.AudioContext();
    master = ctx.createGain();
    // Keeps overlapping win sounds from clipping.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 8;
    master.connect(limiter).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return { ctx, out: master };
}

interface PlayOptions {
  gain?: number;
  delay?: number;
  rate?: number;
  /** Repeat until stopped, or for this many seconds. */
  loop?: boolean | number;
}

/** Fades out, so that stopping never clicks. */
type Stop = (fadeSeconds?: number) => void;

function play(name: string, options: PlayOptions = {}): Stop | null {
  const { gain = 1, delay = 0, rate = 1, loop = false } = options;
  const buffer = buffers.get(name);
  const audio = buffer && output();
  if (!audio) return null;
  const at = audio.ctx.currentTime + delay;
  const source = audio.ctx.createBufferSource();
  const level = audio.ctx.createGain();
  source.buffer = buffer;
  source.loop = loop !== false;
  source.playbackRate.value = rate;
  level.gain.value = gain;
  source.connect(level).connect(audio.out);
  source.start(at);
  if (typeof loop === 'number') source.stop(at + loop);
  return (fade = 0.04) => {
    const now = audio.ctx.currentTime;
    level.gain.setTargetAtTime(0, now, fade / 4);
    source.stop(now + fade);
  };
}

let stopReels: Stop | null = null;
let stopSuspense: Stop | null = null;
let suspenseTimer = 0;
let winStops: Array<Stop | null> = [];

export function playNeonClick(): void {
  play('click', { gain: 0.5 });
}

export function playNeonSpin(): void {
  stopNeonReels();
  playNeonClick();
  if (!play('spin', { gain: 0.7, delay: 0.05 })) synthSpin();
  stopReels = play('reel_loop', { gain: 0.22, delay: 0.25, loop: true });
}

/** Silence the spinning reels: the last one landed, or the spin failed. */
export function stopNeonReels(): void {
  stopReels?.(0.09);
  stopReels = null;
}

/** `scatters` is how many have landed so far, or 0 when this reel has none. */
export function playNeonReelStop(reel: number, scatters = 0): void {
  if (reel === 4) stopNeonReels();
  const rate = 0.98 + Math.random() * 0.04; // no two stops sound exactly alike
  if (!play(`stop${reel + 1}`, { gain: 0.8, rate })) {
    synthReelStop(reel, scatters);
    return;
  }
  if (scatters > 0) play(`scatter${Math.min(scatters, 5)}`, { gain: 0.55 + scatters * 0.08 });
}

/** Rising tension while the next reel could complete the scatters. */
export function setNeonSuspense(active: boolean): void {
  window.clearTimeout(suspenseTimer);
  if (!buffers.has('riser')) {
    synthSuspense(active);
    return;
  }
  if (active) {
    stopSuspense ??= play('riser', { gain: 0.5 });
    return;
  }
  // Suspense ends and restarts between two reels; one riser should carry through both.
  suspenseTimer = window.setTimeout(() => {
    stopSuspense?.(0.12);
    stopSuspense = null;
  }, 30);
}

export function playNeonWin(multiplier: number): void {
  stopNeonWin();
  const tier = TIERS.find((t) => multiplier >= t.min);
  const main = play(tier?.sound ?? 'win_small');
  if (!main) {
    synthWin(multiplier);
    return;
  }
  winStops = [main];
  // Without motion there are no coins and the amount does not count up.
  if (!tier || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const loop = tier.seconds * COUNT_SHARE;
  winStops.push(play('count_loop', { gain: 0.16, delay: COUNT_START, loop }));
  const coins = tier.min >= 8 ? [0.15, 0.9] : [0.15];
  coins.forEach((delay) => winStops.push(play('coins', { gain: 0.33, delay })));
}

/** The celebration ended or was skipped. */
export function stopNeonWin(): void {
  winStops.forEach((stop) => stop?.(0.25));
  winStops = [];
}

/** Leaving the game. */
export function stopNeonSounds(): void {
  stopNeonReels();
  stopNeonWin();
  setNeonSuspense(false);
}
