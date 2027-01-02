import { Container, Sprite, type Texture } from 'pixi.js';

interface Particle {
  sprite: Sprite;
  vx: number;
  vy: number;
  gravity: number;
  life: number;
  maxLife: number;
  size: number;
  /** Coins flip around their vertical axis; sparks do not. */
  flip: number;
  phase: number;
}

const MAX_PARTICLES = 320;

export class NeonParticles {
  readonly view = new Container();
  private live: Particle[] = [];
  private pool: Sprite[] = [];

  constructor(
    private readonly spark: Texture,
    private readonly coin: Texture
  ) {}

  burst(x: number, y: number, color: number, count: number, speed = 420): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const v = speed * (0.25 + Math.random() * 0.75);
      this.add(this.spark, x, y, {
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v,
        gravity: 260,
        maxLife: 0.45 + Math.random() * 0.45,
        size: 10 + Math.random() * 20,
        flip: 0,
        tint: color,
        additive: true,
      });
    }
  }

  coins(x: number, y: number, count: number, power = 1100): void {
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.5;
      const v = power * (0.55 + Math.random() * 0.55);
      this.add(this.coin, x, y, {
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v,
        gravity: 1700,
        maxLife: 1.5 + Math.random() * 0.6,
        size: 34 + Math.random() * 26,
        flip: 7 + Math.random() * 9,
        tint: 0xffffff,
        additive: false,
      });
    }
  }

  update(dt: number): void {
    this.live = this.live.filter((p) => {
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.sprite.visible = false;
        this.pool.push(p.sprite);
        return false;
      }
      p.vy += p.gravity * dt;
      p.sprite.x += p.vx * dt;
      p.sprite.y += p.vy * dt;
      const left = 1 - p.life / p.maxLife;
      const scale = p.size / p.sprite.texture.width;
      if (p.flip > 0) {
        p.phase += p.flip * dt;
        p.sprite.scale.set(scale * Math.max(0.12, Math.abs(Math.cos(p.phase))), scale);
        p.sprite.alpha = Math.min(1, left * 4);
      } else {
        p.sprite.scale.set(scale * left);
        p.sprite.alpha = left;
      }
      return true;
    });
  }

  clear(): void {
    for (const p of this.live) {
      p.sprite.visible = false;
      this.pool.push(p.sprite);
    }
    this.live = [];
  }

  private add(
    texture: Texture,
    x: number,
    y: number,
    o: Pick<Particle, 'vx' | 'vy' | 'gravity' | 'maxLife' | 'size' | 'flip'> & {
      tint: number;
      additive: boolean;
    }
  ): void {
    if (this.live.length >= MAX_PARTICLES) return;
    let sprite = this.pool.pop();
    if (!sprite) {
      sprite = new Sprite();
      sprite.anchor.set(0.5);
      this.view.addChild(sprite);
    }
    sprite.texture = texture;
    sprite.tint = o.tint;
    sprite.blendMode = o.additive ? 'add' : 'normal';
    sprite.position.set(x, y);
    sprite.scale.set(0);
    sprite.visible = true;
    this.live.push({
      sprite,
      vx: o.vx,
      vy: o.vy,
      gravity: o.gravity,
      life: 0,
      maxLife: o.maxLife,
      size: o.size,
      flip: o.flip,
      phase: Math.random() * Math.PI,
    });
  }
}
