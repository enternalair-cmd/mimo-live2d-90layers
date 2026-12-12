/**
 * Core Mathematical Primitives for Zero-SDK WebGL2 2.5D Rigging:
 *  1. 4x4 Cubic Bézier Surface Free-Form Deformation (FFD)
 *  2. 1D Cubic Bézier Path Deformer (brows, upper lashes, lips)
 *  3. MultiPendulumChain (Physics3 coupled multi-link damped spring-pendulum ODE)
 *  4. OneEuroFilter (jitter-free adaptive filter for ARKit 52 face tracking)
 */

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Cubic Bernstein basis polynomials B_0..B_3(t) */
export function bernstein3(t: number, out: [number, number, number, number]): void {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  out[0] = mt2 * mt;
  out[1] = 3 * mt2 * t;
  out[2] = 3 * mt * t2;
  out[3] = t2 * t;
}

/**
 * Evaluate a 4x4 Cubic Bézier Surface displacement field (16 2D control point offsets).
 * `cpX` and `cpY` are flat 16-element arrays indexed as `row * 4 + col` (row = v, col = u).
 */
const _bu: [number, number, number, number] = [0, 0, 0, 0];
const _bv: [number, number, number, number] = [0, 0, 0, 0];

export function evalBezierSurface4x4(
  cpX: Float32Array | number[],
  cpY: Float32Array | number[],
  u: number,
  v: number,
): [number, number] {
  bernstein3(clamp(u, 0, 1), _bu);
  bernstein3(clamp(v, 0, 1), _bv);
  let dx = 0;
  let dy = 0;
  for (let row = 0; row < 4; row++) {
    const bv = _bv[row];
    const base = row * 4;
    for (let col = 0; col < 4; col++) {
      const w = bv * _bu[col];
      dx += cpX[base + col] * w;
      dy += cpY[base + col] * w;
    }
  }
  return [dx, dy];
}

/**
 * Evaluate 1D Cubic Bézier displacement along 4 control points (u in [0..1]).
 * Used for smooth eyelash blink arching, eyebrow Y/Angle/Form shaping, and lip curves.
 */
export function evalBezierCurve1D(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number,
): number {
  const u = clamp(t, 0, 1);
  const mt = 1 - u;
  return (
    mt * mt * mt * p0 +
    3 * mt * mt * u * p1 +
    3 * mt * u * u * p2 +
    u * u * u * p3
  );
}

export interface PendulumLinkConfig {
  length: number;
  reaction: number;
  damping: number;
  stiffness: number;
  scale: number;
}

interface PendulumLinkState {
  angle: number;
  vel: number;
  cfg: PendulumLinkConfig;
}

/**
 * Physics3 Coupled Multi-Segment Pendulum Chain.
 * Child links inherit parent angular acceleration and velocity for authentic S-wave
 * follow-through on twin-tails, side hair, ribbons, and plushie straps.
 */
export class MultiPendulumChain {
  private links: PendulumLinkState[];
  private prevInput = 0;
  private smoothVel = 0;
  private smoothAcc = 0;
  private initialized = false;

  constructor(configs: PendulumLinkConfig[]) {
    this.links = configs.map((cfg) => ({ angle: 0, vel: 0, cfg }));
  }

  reset(): void {
    this.prevInput = 0;
    this.smoothVel = 0;
    this.smoothAcc = 0;
    this.initialized = false;
    for (const l of this.links) {
      l.angle = 0;
      l.vel = 0;
    }
  }

  impulse(strength: number): void {
    for (let i = 0; i < this.links.length; i++) {
      // Smoothly taper impulse down multi-link chains so lower links follow through cleanly without chaotic whipping
      const taper = 1 / (1 + i * 0.22);
      this.links[i].vel = clamp(this.links[i].vel + strength * taper, -18, 18);
    }
  }

  step(
    inputPos: number,
    dtRaw: number,
    opts?: { wind?: number; dampingScale?: number; gravityGain?: number },
  ): number[] {
    const dt = clamp(dtRaw, 0.001, 0.05);
    const wind = opts?.wind ?? 0;
    const dampScale = opts?.dampingScale ?? 1.0;
    const gravGain = opts?.gravityGain ?? 1.0;

    if (!this.initialized) {
      this.prevInput = inputPos;
      this.smoothVel = 0;
      this.smoothAcc = 0;
      this.initialized = true;
    }

    // Frame-rate-independent exponential low-pass differentiation:
    // Completely immune to 180Hz/240Hz RAF vs 60Hz mouse pointer quantization spikes!
    const rawVel = clamp((inputPos - this.prevInput) / dt, -140, 140);
    const aV = 1 - Math.exp(-12 * dt);
    const prevSmoothVel = this.smoothVel;
    this.smoothVel += (rawVel - this.smoothVel) * aV;

    const rawAcc = clamp((this.smoothVel - prevSmoothVel) / dt, -120, 120);
    const aA = 1 - Math.exp(-10 * dt);
    this.smoothAcc += (rawAcc - this.smoothAcc) * aA;
    this.prevInput = inputPos;

    let parentAcc = -this.smoothAcc * 0.042;
    let parentVel = -this.smoothVel * 0.032;
    const outputs: number[] = [];

    for (let i = 0; i < this.links.length; i++) {
      const link = this.links[i];
      const c = link.cfg;
      const drive = (parentAcc * c.reaction + parentVel * 0.30 + wind) / Math.max(0.30, c.length);
      const restore = -c.stiffness * link.angle;
      const damp = -(c.damping * dampScale) * link.vel;
      const acc = drive + restore + damp;

      link.vel = clamp(link.vel + acc * dt, -16, 16);
      link.angle = clamp(link.angle + link.vel * dt, -1.35, 1.35);

      // Gentle physically stable cascade (zero chaotic multi-pendulum flailing!)
      parentAcc = acc * 0.34 + link.angle * c.stiffness * 0.08;
      parentVel = link.vel * 0.45;

      outputs.push(link.angle * c.scale * gravGain);
    }
    return outputs;
  }
}

/**
 * Adaptive One-Euro Filter (Casiez et al., CHI 2012).
 * Eliminates webcam landmark micro-jitter while keeping fast head turns snappy.
 */
export class OneEuroFilter {
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;
  private xPrev: number | null = null;
  private dxPrev = 0;

  constructor(minCutoff = 1.2, beta = 0.08, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  setSmoothing(smoothing: number): void {
    // smoothing in [0..1]: higher = smoother
    const s = clamp(smoothing, 0, 1);
    this.minCutoff = lerp(2.8, 0.35, s);
    this.beta = lerp(0.18, 0.015, s);
  }

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
  }

  private alpha(cutoff: number, dt: number): number {
    const tau = 1.0 / (2 * Math.PI * Math.max(0.01, cutoff));
    return 1.0 / (1.0 + tau / Math.max(0.001, dt));
  }

  filter(x: number, dt: number): number {
    if (this.xPrev === null) {
      this.xPrev = x;
      this.dxPrev = 0;
      return x;
    }
    const safeDt = clamp(dt, 0.001, 0.1);
    const dx = (x - this.xPrev) / safeDt;
    const aD = this.alpha(this.dCutoff, safeDt);
    const edx = lerp(this.dxPrev, dx, aD);
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    const aX = this.alpha(cutoff, safeDt);
    const xHat = lerp(this.xPrev, x, aX);
    this.xPrev = xHat;
    this.dxPrev = edx;
    return xHat;
  }
}
