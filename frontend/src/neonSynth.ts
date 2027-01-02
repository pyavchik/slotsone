import { output } from './neonSound';

/** Simple live synthesis, used only when a sound file could not be loaded. */

let noiseBuffer: AudioBuffer | null = null;
let stopRiser: (() => void) | null = null;

interface Note {
  freq: number;
  to?: number;
  seconds: number;
  gain: number;
  type?: OscillatorType;
  delay?: number;
}

function note({ freq, to, seconds, gain, type = 'sine', delay = 0 }: Note): void {
  const audio = output();
  if (!audio) return;
  const at = audio.ctx.currentTime + delay;
  const osc = audio.ctx.createOscillator();
  const env = audio.ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, at + seconds);
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(gain, at + 0.006);
  env.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  osc.connect(env).connect(audio.out);
  osc.start(at);
  osc.stop(at + seconds + 0.02);
}

function noise(from: number, to: number, seconds: number, gain: number): void {
  const audio = output();
  if (!audio) return;
  const { ctx: ac, out } = audio;
  if (!noiseBuffer) {
    noiseBuffer = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const at = ac.currentTime;
  const source = ac.createBufferSource();
  source.buffer = noiseBuffer;
  source.loop = true;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + seconds);
  const env = ac.createGain();
  env.gain.setValueAtTime(gain, at);
  env.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  source.connect(filter).connect(env).connect(out);
  source.start(at);
  source.stop(at + seconds);
}

export function synthSpin(): void {
  noise(300, 2400, 0.32, 0.12);
  note({ freq: 110, to: 220, seconds: 0.18, gain: 0.07, type: 'triangle' });
}

/** `scatters` is how many have landed so far, or 0 when this reel has none. */
export function synthReelStop(reel: number, scatters = 0): void {
  note({ freq: 120 + reel * 8, to: 48, seconds: 0.16, gain: 0.24 });
  noise(1800, 500, 0.05, 0.12);
  if (scatters === 0) return;
  const root = 523.25 * 2 ** ((Math.min(scatters, 5) - 1) / 4);
  [1, 1.5, 2, 3].forEach((ratio, i) =>
    note({ freq: root * ratio, seconds: 0.7 - i * 0.1, gain: 0.07, delay: i * 0.05 })
  );
}

/** A rising hum while the next reel could complete the scatters. */
export function synthSuspense(active: boolean): void {
  stopRiser?.();
  stopRiser = null;
  const audio = active ? output() : null;
  if (!audio) return;
  const at = audio.ctx.currentTime;
  const osc = audio.ctx.createOscillator();
  const pulse = audio.ctx.createOscillator();
  const depth = audio.ctx.createGain();
  const level = audio.ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(196, at);
  osc.frequency.exponentialRampToValueAtTime(587, at + 1.9);
  pulse.frequency.setValueAtTime(7, at);
  pulse.frequency.linearRampToValueAtTime(15, at + 1.9);
  depth.gain.value = 0.03;
  level.gain.value = 0.05;
  pulse.connect(depth).connect(level.gain);
  osc.connect(level).connect(audio.out);
  osc.start(at);
  pulse.start(at);
  // Never hum forever, even if the reels are torn down mid-spin.
  osc.stop(at + 4);
  pulse.stop(at + 4);
  stopRiser = () => {
    osc.stop();
    pulse.stop();
  };
}

const SCALE = [261.63, 293.66, 329.63, 392, 440]; // C major pentatonic

export function synthWin(multiplier: number): void {
  const count = multiplier >= 40 ? 30 : multiplier >= 18 ? 22 : multiplier >= 8 ? 15 : 0;
  const notes = count || (multiplier >= 3 ? 7 : 4);
  for (let i = 0; i < notes; i++) {
    const freq = SCALE[i % 5]! * 2 ** (1 + (Math.floor(i / 5) % 3));
    note({ freq, seconds: 0.32, gain: 0.075, type: 'triangle', delay: i * 0.085 });
    note({ freq: freq * 2, seconds: 0.18, gain: 0.025, delay: i * 0.085 });
  }
  if (!count) return;
  note({ freq: 130, to: 42, seconds: 0.6, gain: 0.3 });
  for (const freq of [261.63, 329.63, 392, 523.25]) {
    note({ freq, seconds: 1.6, gain: 0.06, type: 'triangle', delay: count * 0.085 });
  }
}
