export const SVG_NS = "http://www.w3.org/2000/svg";

export interface SpringState {
  value: number;
  velocity: number;
  target: number;
}

export interface SpringConfig {
  stiffness: number;
  damping: number;
  precision?: number;
}

/**
 * Pure 2nd-order damped spring ODE step with fixed 2-substep integration
 * for stability across frame drops or tab switches.
 */
export function stepSpring(
  state: SpringState,
  dtSec: number,
  config: SpringConfig,
): { next: SpringState; settled: boolean } {
  const clampedDt = Math.max(0.001, Math.min(0.032, dtSec));
  const subDt = clampedDt / 2;
  const precision = config.precision ?? 0.002;

  let value = state.value;
  let velocity = state.velocity;
  const target = state.target;

  for (let i = 0; i < 2; i++) {
    const displacement = value - target;
    const accel = -config.stiffness * displacement - config.damping * velocity;
    velocity += accel * subDt;
    value += velocity * subDt;
  }

  if (Math.abs(target - value) < precision && Math.abs(velocity) < precision) {
    return {
      next: { value: target, velocity: 0, target },
      settled: true,
    };
  }

  return {
    next: { value, velocity, target },
    settled: false,
  };
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export class SpringAnimator {
  private state: SpringState;
  private config: SpringConfig;
  private onUpdate: (value: number, velocity: number) => void;
  private rafId: number | null = null;
  private lastTs = 0;
  private destroyed = false;

  constructor(
    initialValue: number,
    config: SpringConfig,
    onUpdate: (value: number, velocity: number) => void,
  ) {
    this.state = { value: initialValue, velocity: 0, target: initialValue };
    this.config = config;
    this.onUpdate = onUpdate;
  }

  public getValue(): number {
    return this.state.value;
  }

  public getVelocity(): number {
    return this.state.velocity;
  }

  public getTarget(): number {
    return this.state.target;
  }

  public snap(value: number): void {
    this.stop();
    this.state = { value, velocity: 0, target: value };
    this.onUpdate(value, 0);
  }

  public setTarget(target: number, impulse = 0): void {
    if (this.destroyed) return;
    if (prefersReducedMotion()) {
      this.snap(target);
      return;
    }
    this.state = {
      value: this.state.value,
      velocity: this.state.velocity + impulse,
      target,
    };
    this.ensureLoop();
  }

  public kick(impulse: number): void {
    if (this.destroyed || prefersReducedMotion()) return;
    this.state = {
      ...this.state,
      velocity: this.state.velocity + impulse,
    };
    this.ensureLoop();
  }

  private ensureLoop(): void {
    if (this.rafId !== null || this.destroyed) return;
    this.lastTs = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  private tick = (ts: number): void => {
    this.rafId = null;
    if (this.destroyed) return;

    const dtSec = Math.max(0.001, (ts - this.lastTs) / 1000);
    this.lastTs = ts;

    const { next, settled } = stepSpring(this.state, dtSec, this.config);
    this.state = next;
    this.onUpdate(next.value, next.velocity);

    if (!settled && !this.destroyed) {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  };

  private stop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.stop();
  }
}

/**
 * Deterministic pseudo-random noise in [-1, 1] for stable hand-drawn SVG paths.
 */
export function seededNoise(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return (s - Math.floor(s)) * 2 - 1;
}

export function createSvgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
  }
  return el;
}

function fmt(n: number): string {
  return n.toFixed(2);
}

/**
 * Generates an organic hand-drawn rounded rectangle SVG path.
 */
export function wobblyRectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  seed: number,
  amp = 0.85,
): string {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  const j = (idx: number) => seededNoise(seed + idx * 17.3) * amp;

  const x0 = x + j(1);
  const y0 = y + j(2);
  const x1 = x + w + j(3);
  const y1 = y + h + j(4);

  const midTopX = x + w * 0.5 + j(5);
  const midTopY = y + j(6);
  const midRightX = x + w + j(7);
  const midRightY = y + h * 0.5 + j(8);
  const midBotX = x + w * 0.5 + j(9);
  const midBotY = y + h + j(10);
  const midLeftX = x + j(11);
  const midLeftY = y + h * 0.5 + j(12);

  return [
    `M ${fmt(x0 + rr)} ${fmt(y0)}`,
    `Q ${fmt(midTopX)} ${fmt(midTopY)} ${fmt(x1 - rr)} ${fmt(y0 + j(13) * 0.5)}`,
    `Q ${fmt(x1)} ${fmt(y0)} ${fmt(x1 + j(14) * 0.4)} ${fmt(y0 + rr)}`,
    `Q ${fmt(midRightX)} ${fmt(midRightY)} ${fmt(x1)} ${fmt(y1 - rr)}`,
    `Q ${fmt(x1)} ${fmt(y1)} ${fmt(x1 - rr)} ${fmt(y1 + j(15) * 0.5)}`,
    `Q ${fmt(midBotX)} ${fmt(midBotY)} ${fmt(x0 + rr)} ${fmt(y1)}`,
    `Q ${fmt(x0)} ${fmt(y1)} ${fmt(x0 + j(16) * 0.4)} ${fmt(y1 - rr)}`,
    `Q ${fmt(midLeftX)} ${fmt(midLeftY)} ${fmt(x0)} ${fmt(y0 + rr)}`,
    `Q ${fmt(x0)} ${fmt(y0)} ${fmt(x0 + rr)} ${fmt(y0)}`,
    "Z",
  ].join(" ");
}

/**
 * Generates a closed smooth hand-drawn circle SVG path.
 */
export function wobblyCirclePath(
  cx: number,
  cy: number,
  r: number,
  seed: number,
  amp = 0.8,
  segments = 12,
): string {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const dr = seededNoise(seed + i * 29.7) * amp;
    const rad = Math.max(0.5, r + dr);
    pts.push({
      x: cx + Math.cos(angle) * rad,
      y: cy + Math.sin(angle) * rad,
    });
  }

  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });

  const firstMid = mid(pts[segments - 1], pts[0]);
  const parts: string[] = [`M ${fmt(firstMid.x)} ${fmt(firstMid.y)}`];
  for (let i = 0; i < segments; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % segments];
    const m = mid(curr, next);
    parts.push(`Q ${fmt(curr.x)} ${fmt(curr.y)} ${fmt(m.x)} ${fmt(m.y)}`);
  }
  parts.push("Z");
  return parts.join(" ");
}

/**
 * Generates an organic hand-drawn open circular arc SVG path.
 * Angles are in degrees (0 = 3 o'clock, -90 = 12 o'clock, 180 = 9 o'clock).
 */
export function wobblyArcPath(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
  seed: number,
  amp = 0.55,
): string {
  const span = Math.abs(endDeg - startDeg);
  const steps = Math.max(4, Math.ceil(span / 18));
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const deg = startDeg + (endDeg - startDeg) * t;
    const radAngle = (deg * Math.PI) / 180;
    const dr = seededNoise(seed + i * 19.1) * amp;
    const rad = Math.max(0.5, r + dr);
    pts.push({
      x: cx + Math.cos(radAngle) * rad,
      y: cy + Math.sin(radAngle) * rad,
    });
  }

  const parts: string[] = [`M ${fmt(pts[0].x)} ${fmt(pts[0].y)}`];
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const mx = (prev.x + curr.x) / 2;
    const my = (prev.y + curr.y) / 2;
    if (i === 1) {
      parts.push(`L ${fmt(mx)} ${fmt(my)}`);
    } else {
      parts.push(`Q ${fmt(prev.x)} ${fmt(prev.y)} ${fmt(mx)} ${fmt(my)}`);
    }
  }
  const last = pts[pts.length - 1];
  parts.push(`L ${fmt(last.x)} ${fmt(last.y)}`);
  return parts.join(" ");
}

/**
 * Runs a subtle 3-frame (~7 FPS) line-boil cycle ONLY while active (hover / drag).
 * Sleeps at 0% CPU when idle and disables itself under prefers-reduced-motion.
 */
export class HoverBoilController {
  private frame = 0;
  private timer: number | null = null;
  private active = false;
  private onFrame: (frame: number) => void;
  private intervalMs: number;

  constructor(onFrame: (frame: number) => void, intervalMs = 140) {
    this.onFrame = onFrame;
    this.intervalMs = intervalMs;
  }

  public getFrame(): number {
    return this.frame;
  }

  public setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    if (!active || prefersReducedMotion()) {
      this.stop();
      if (this.frame !== 0) {
        this.frame = 0;
        this.onFrame(0);
      }
      return;
    }
    this.timer = window.setInterval(() => {
      this.frame = (this.frame + 1) % 3;
      this.onFrame(this.frame);
    }, this.intervalMs);
  }

  private stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  public destroy(): void {
    this.active = false;
    this.stop();
  }
}
