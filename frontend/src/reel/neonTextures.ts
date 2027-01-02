import { Assets, Texture } from 'pixi.js';
import { symbolColorCss, symbolImageFileName, symbolShortLabel } from '../symbols';

/** Everything is baked once into canvases, so the running game needs no expensive filters. */

export interface SymbolTextures {
  sharp: Texture;
  blurred: Texture;
  glow: Texture;
  /** White silhouette that keeps the passing shine inside the symbol. */
  mask: Texture;
}

const SYMBOL_PX = 320;
/** Glow and blur textures are larger than the symbol so their edges fade out. */
export const GLOW_SCALE = 1.5;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w);
  canvas.height = Math.ceil(h);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  return [canvas, ctx];
}

/** Pixi's global cache would keep every baked texture alive after the game closes. */
const UNCACHED = true;

/** Mipmaps keep symbols smooth when the machine is scaled down on phones. */
function toTexture(canvas: HTMLCanvasElement): Texture {
  const texture = Texture.from(canvas, UNCACHED);
  texture.source.autoGenerateMipmaps = true;
  return texture;
}

function bakeBlur(image: CanvasImageSource): Texture {
  const size = SYMBOL_PX * GLOW_SCALE;
  const offset = (size - SYMBOL_PX) / 2;
  const [canvas, ctx] = makeCanvas(size, size);
  const steps = 56;
  const reach = offset * 0.9;
  ctx.globalAlpha = 0.036;
  for (let i = 0; i < steps; i++) {
    const dy = (i / (steps - 1) - 0.5) * 2 * reach;
    ctx.drawImage(image, offset, offset + dy, SYMBOL_PX, SYMBOL_PX);
  }
  return toTexture(canvas);
}

function bakeGlow(image: CanvasImageSource, color: string): Texture {
  const size = SYMBOL_PX * GLOW_SCALE;
  const offset = (size - SYMBOL_PX) / 2;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.shadowColor = color;
  // Draw the symbol off-canvas so only its coloured shadow lands in the texture.
  ctx.shadowOffsetX = size * 2;
  for (const blur of [70, 34]) {
    ctx.shadowBlur = blur;
    ctx.drawImage(image, offset - size * 2, offset, SYMBOL_PX, SYMBOL_PX);
  }
  return toTexture(canvas);
}

function bakeMask(image: CanvasImageSource): Texture {
  const size = 192;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.drawImage(image, 0, 0, size, size);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  return Texture.from(canvas, UNCACHED);
}

/** The slanted light band that sweeps across a resting symbol. */
export function bakeShine(): Texture {
  const [canvas, ctx] = makeCanvas(128, 8);
  const g = ctx.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 8);
  return Texture.from(canvas, UNCACHED);
}

/** A neon letter, shown until the real image arrives or if it fails to load. */
export function bakePlaceholder(id: string): SymbolTextures {
  const [canvas, ctx] = makeCanvas(SYMBOL_PX, SYMBOL_PX);
  const label = symbolShortLabel(id);
  ctx.font = `700 ${label.length > 2 ? 110 : 190}px "Bebas Neue", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = symbolColorCss(id);
  ctx.fillText(label, SYMBOL_PX / 2, SYMBOL_PX / 2 + 10, SYMBOL_PX - 20);
  return {
    sharp: toTexture(canvas),
    blurred: bakeBlur(canvas),
    glow: Texture.EMPTY,
    mask: Texture.EMPTY,
  };
}

/** Free what was baked for one symbol. The sharp image is shared through Assets unless baked too. */
export function destroySymbolTextures(textures: SymbolTextures): void {
  for (const texture of [textures.blurred, textures.glow, textures.mask]) {
    if (texture !== Texture.EMPTY) texture.destroy(true);
  }
  if (textures.sharp.source.resource instanceof HTMLCanvasElement) textures.sharp.destroy(true);
}

export async function loadSymbolTextures(id: string): Promise<SymbolTextures> {
  const file = symbolImageFileName(id).replace(/\.png$/, '.webp');
  const sharp = await Assets.load<Texture>({
    src: `/symbols/neon/${file}`,
    data: { autoGenerateMipmaps: true },
  });
  const image = sharp.source.resource as CanvasImageSource;
  return {
    sharp,
    blurred: bakeBlur(image),
    glow: bakeGlow(image, symbolColorCss(id)),
    mask: bakeMask(image),
  };
}

export function bakeSpark(): Texture {
  const [canvas, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return toTexture(canvas);
}

export function bakeCoin(): Texture {
  const [canvas, ctx] = makeCanvas(96, 96);
  const g = ctx.createLinearGradient(14, 8, 82, 88);
  g.addColorStop(0, '#fff6c9');
  g.addColorStop(0.35, '#ffd24a');
  g.addColorStop(0.7, '#f09a1a');
  g.addColorStop(1, '#ffe08a');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(48, 48, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(146,78,6,0.75)';
  ctx.beginPath();
  ctx.arc(48, 48, 33, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(146,78,6,0.85)';
  ctx.font = '700 44px "Bebas Neue", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('$', 48, 51);
  return toTexture(canvas);
}

export function bakeRays(): Texture {
  const size = 1024;
  const c = size / 2;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.translate(c, c);
  const rays = 18;
  for (let i = 0; i < rays; i++) {
    ctx.rotate((Math.PI * 2) / rays);
    const g = ctx.createLinearGradient(0, 0, c, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.8)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(c, -c * 0.085);
    ctx.lineTo(c, c * 0.085);
    ctx.fill();
  }
  return toTexture(canvas);
}

/** Margin around the reel window, in machine units, that holds the neon tube and its glow. */
export const FRAME_MARGIN = 64;

export function bakeCabinet(w: number, h: number, reels: number, laneW: number, step: number) {
  const k = 1.5;
  const [canvas, ctx] = makeCanvas((w + FRAME_MARGIN * 2) * k, (h + FRAME_MARGIN * 2) * k);
  ctx.scale(k, k);
  ctx.translate(FRAME_MARGIN, FRAME_MARGIN);

  ctx.fillStyle = 'rgba(6,5,20,0.86)';
  ctx.beginPath();
  ctx.roundRect(-14, -14, w + 28, h + 28, 30);
  ctx.fill();

  for (let i = 0; i < reels; i++) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(70,60,160,0.04)');
    g.addColorStop(0.5, 'rgba(110,96,230,0.2)');
    g.addColorStop(1, 'rgba(70,60,160,0.04)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(i * step, 0, laneW, h, 14);
    ctx.fill();
  }

  const tube = ctx.createLinearGradient(0, 0, w, h);
  tube.addColorStop(0, '#22e6ff');
  tube.addColorStop(0.5, '#8b5cff');
  tube.addColorStop(1, '#ff2fb9');
  const passes: Array<[number, number, number]> = [
    [10, 46, 0.35],
    [6, 22, 0.8],
  ];
  for (const [width, blur, alpha] of passes) {
    ctx.globalAlpha = alpha;
    ctx.shadowBlur = blur * k;
    ctx.shadowColor = '#8b5cff';
    ctx.lineWidth = width;
    ctx.strokeStyle = tube;
    ctx.beginPath();
    ctx.roundRect(-14, -14, w + 28, h + 28, 30);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.9;
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(-14, -14, w + 28, h + 28, 30);
  ctx.stroke();
  return toTexture(canvas);
}

/** How far the glass reaches past the reel window: up to the inner edge of the neon tube. */
export const GLASS_MARGIN = 12;
export const GLASS_RADIUS = 28;

/** Dark falloff that makes flat strips read as round reels, and hides symbols before the tube. */
export function bakeReelShade(w: number, h: number): Texture {
  const fullW = w + GLASS_MARGIN * 2;
  const fullH = h + GLASS_MARGIN * 2;
  const [canvas, ctx] = makeCanvas(fullW, fullH);
  const g = ctx.createLinearGradient(0, 0, 0, fullH);
  for (const [stop, alpha] of [
    [0, 1],
    [0.035, 0.84],
    [0.17, 0.12],
    [0.5, 0],
  ] as const) {
    g.addColorStop(stop, `rgba(5,3,18,${alpha})`);
    g.addColorStop(1 - stop, `rgba(5,3,18,${alpha})`);
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(0, 0, fullW, fullH, GLASS_RADIUS);
  ctx.fill();
  return toTexture(canvas);
}
