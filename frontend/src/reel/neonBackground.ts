import { Geometry, Mesh, Shader, UniformGroup } from 'pixi.js';

const vertex = `#version 300 es
in vec2 aPosition;
out vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform float uTime;
uniform float uAspect;
uniform float uEnergy;

void main() {
  vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  vec3 cyan = vec3(0.05, 0.75, 1.0);
  vec3 violet = vec3(0.42, 0.2, 1.0);
  vec3 pink = vec3(1.0, 0.12, 0.66);

  vec3 col = mix(vec3(0.022, 0.012, 0.07), vec3(0.05, 0.02, 0.13), vUv.y);

  // Drifting light ribbons
  float w1 = sin(p.x * 2.1 + uTime * 0.23) * 0.16 + sin(p.x * 4.7 - uTime * 0.17) * 0.05;
  float w2 = sin(p.x * 1.7 - uTime * 0.19 + 2.0) * 0.2;
  float gain = 0.55 + uEnergy * 0.9;
  col += violet * gain * 0.34 * exp(-abs(p.y - 0.12 - w1) * 6.0);
  col += pink * gain * 0.2 * exp(-abs(p.y + 0.1 - w2) * 7.0);
  col += cyan * gain * 0.13 * exp(-abs(p.y - 0.3 + w2 * 0.6) * 9.0);

  // Perspective floor grid, fading into the horizon
  float depth = -0.26 - p.y;
  if (depth > 0.0) {
    float z = 0.16 / (depth + 0.012);
    vec2 g = vec2(p.x * z * 2.4, z * 1.6 + uTime * (0.16 + uEnergy * 0.6));
    vec2 d = abs(fract(g) - 0.5);
    vec2 fw = fwidth(g) * 1.4;
    vec2 l = smoothstep(vec2(0.5) - fw, vec2(0.5), d);
    float fade = smoothstep(0.0, 0.22, depth);
    col += mix(pink, cyan, vUv.x) * max(l.x, l.y) * fade * (0.3 + uEnergy * 0.4);
  }

  col *= 1.0 - 0.55 * dot(p, p);
  fragColor = vec4(col, 1.0);
}`;

export class NeonBackground {
  readonly view: Mesh<Geometry, Shader>;
  private readonly uniforms: UniformGroup<{
    uTime: { value: number; type: 'f32' };
    uAspect: { value: number; type: 'f32' };
    uEnergy: { value: number; type: 'f32' };
  }>;
  /** 0 is idle and 1 is full celebration. Tween it directly. */
  energy = 0;

  constructor() {
    this.uniforms = new UniformGroup({
      uTime: { value: 0, type: 'f32' },
      uAspect: { value: 1, type: 'f32' },
      uEnergy: { value: 0, type: 'f32' },
    });
    this.view = new Mesh({
      geometry: new Geometry({ attributes: { aPosition: [-1, -1, 3, -1, -1, 3] } }),
      shader: Shader.from({ gl: { vertex, fragment }, resources: { neon: this.uniforms } }),
    });
  }

  resize(width: number, height: number): void {
    this.uniforms.uniforms.uAspect = width / Math.max(1, height);
  }

  update(deltaSeconds: number): void {
    this.uniforms.uniforms.uTime += deltaSeconds;
    this.uniforms.uniforms.uEnergy = this.energy;
  }
}
