import type { SliderDef, SliderKind } from "./types.ts";
import {
  HoverBoilController,
  SpringAnimator,
  createSvgEl,
  wobblyArcPath,
  wobblyCirclePath,
  wobblyRectPath,
} from "./tactile-physics.ts";

export type TactileWidgetKind = "dial" | "gauge" | "capsule" | "radio" | "toggle" | "jelly";
export type CardAccent = "peach" | "mint" | "butter" | "lavender" | "accent";
export type WashiTapeStyle = "none" | "mint" | "lavender" | "peach";
export type ExpressionMode = "energy" | "motivation" | "friction" | "depth" | "neutral";

export interface TactileWidgetMeta {
  code: string;
  widgetType: TactileWidgetKind;
  accent: CardAccent;
  tape: WashiTapeStyle;
  spanTwo?: boolean;
  expressionMode?: ExpressionMode;
  radioStops?: Array<{ value: number; label: string }>;
  invertDisplayPercent?: boolean;
}

export interface TactileWidgetOptions {
  kind: SliderKind;
  widgetType: TactileWidgetKind;
  accent: CardAccent;
  initialValue: number | null;
  step?: number;
  ariaLabel: string;
  leftLabel: string;
  centerLabel?: string;
  rightLabel: string;
  radioStops?: Array<{ value: number; label: string }>;
  expressionMode?: ExpressionMode;
  invertDisplayPercent?: boolean;
  seed?: number;
  onInput: (value: number) => void;
  onCommit?: (value: number) => void;
}

export interface TactileControlHandle {
  el: HTMLElement;
  setValue: (value: number | null) => void;
  destroy: () => void;
}

export interface PushStampOptions {
  label: string;
  savedLabel?: string;
  onPress: () => Promise<void> | void;
}

export interface PushStampHandle {
  el: HTMLElement;
  destroy: () => void;
}

let svgUid = 0;
function nextUid(prefix: string): string {
  svgUid += 1;
  return `bsb-${prefix}-${svgUid}`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function snapValue(raw: number, min: number, max: number, step: number): number {
  const snapped = Math.round(raw / step) * step;
  return clamp(snapped, min, max);
}

function accentColorVar(accent: CardAccent): string {
  switch (accent) {
    case "peach":
      return "var(--bsb-peach)";
    case "mint":
      return "var(--bsb-mint)";
    case "butter":
      return "var(--bsb-butter)";
    case "lavender":
      return "var(--bsb-lavender)";
    default:
      return "var(--bsb-accent)";
  }
}

function attachKeyboardSlider(
  root: HTMLElement,
  min: number,
  max: number,
  step: number,
  getVal: () => number | null,
  setVal: (next: number, commit: boolean) => void,
): void {
  root.addEventListener("keydown", (e) => {
    const base = getVal() ?? (min < 0 ? 0 : min);
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      next = Math.min(max, base + step);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      next = Math.max(min, base - step);
    } else if (e.key === "Home") {
      next = min;
    } else if (e.key === "End") {
      next = max;
    }
    if (next !== null) {
      e.preventDefault();
      setVal(next, true);
    }
  });
}

function setupAria(root: HTMLElement, ariaLabel: string, min: number, max: number): void {
  root.setAttribute("role", "slider");
  root.setAttribute("tabindex", "0");
  root.setAttribute("aria-label", ariaLabel);
  root.setAttribute("aria-valuemin", String(min));
  root.setAttribute("aria-valuemax", String(max));
}

function updateAriaVal(root: HTMLElement, val: number | null): void {
  root.setAttribute("aria-valuenow", val === null ? "" : String(val));
  root.classList.toggle("is-unset", val === null);
}

/**
 * Computes a continuous normalized ratio in [0, 1] from raw value.
 */
function toNorm(val: number, min: number, max: number): number {
  return clamp((val - min) / (max - min), 0, 1);
}

/**
 * Renders a tiny minimalist vector face expression into an SVG <g> group.
 * mood in [0..1]: 0 = low/tired/reluctant, 0.5 = calm, 1 = bright/happy/focused.
 */
function buildFaceParts(parent: SVGGElement, scale = 1): {
  leftEye: SVGPathElement;
  rightEye: SVGPathElement;
  mouth: SVGPathElement;
  blushL: SVGCircleElement;
  blushR: SVGCircleElement;
  sleepZ: SVGTextElement;
  sweat: SVGPathElement;
  update: (mood: number, mode: ExpressionMode, isUnset: boolean) => void;
} {
  const s = (n: number) => (n * scale).toFixed(2);

  const blushL = createSvgEl("circle", {
    cx: s(-10.5),
    cy: s(3.2),
    r: s(2.8),
    fill: "var(--bsb-peach)",
    opacity: "0.45",
  });
  const blushR = createSvgEl("circle", {
    cx: s(10.5),
    cy: s(3.2),
    r: s(2.8),
    fill: "var(--bsb-peach)",
    opacity: "0.45",
  });

  const leftEye = createSvgEl("path", {
    fill: "none",
    stroke: "var(--bsb-ink)",
    "stroke-width": String((1.9 * scale).toFixed(2)),
    "stroke-linecap": "round",
  });
  const rightEye = createSvgEl("path", {
    fill: "none",
    stroke: "var(--bsb-ink)",
    "stroke-width": String((1.9 * scale).toFixed(2)),
    "stroke-linecap": "round",
  });
  const mouth = createSvgEl("path", {
    fill: "none",
    stroke: "var(--bsb-ink)",
    "stroke-width": String((1.8 * scale).toFixed(2)),
    "stroke-linecap": "round",
  });

  const sleepZ = createSvgEl("text", {
    x: s(11),
    y: s(-10),
    fill: "var(--bsb-ink-muted)",
    "font-size": s(8.5),
    "font-weight": "700",
    "font-family": "var(--font-monospace)",
  });
  sleepZ.textContent = "z";

  const sweat = createSvgEl("path", {
    d: `M ${s(12)} ${s(-12)} Q ${s(15.5)} ${s(-6)} ${s(12)} ${s(-4)} Q ${s(8.5)} ${s(-6)} ${s(12)} ${s(-12)} Z`,
    fill: "var(--bsb-mint)",
    stroke: "var(--bsb-ink)",
    "stroke-width": String((1.2 * scale).toFixed(2)),
  });

  parent.append(blushL, blushR, leftEye, rightEye, mouth, sleepZ, sweat);

  const update = (moodRaw: number, mode: ExpressionMode, isUnset: boolean) => {
    const mood = clamp(moodRaw, 0, 1);
    if (isUnset) {
      leftEye.setAttribute("d", `M ${s(-8)} ${s(-2)} L ${s(-4)} ${s(-2)}`);
      rightEye.setAttribute("d", `M ${s(4)} ${s(-2)} L ${s(8)} ${s(-2)}`);
      mouth.setAttribute("d", `M ${s(-3.5)} ${s(5)} L ${s(3.5)} ${s(5)}`);
      blushL.setAttribute("opacity", "0.15");
      blushR.setAttribute("opacity", "0.15");
      sleepZ.setAttribute("opacity", "0");
      sweat.setAttribute("opacity", "0");
      return;
    }

    if (mode === "friction") {
      // mood 0 = easy smooth, mood 1 = stuck / resistant
      if (mood < 0.35) {
        leftEye.setAttribute("d", `M ${s(-8)} ${s(-2)} Q ${s(-6)} ${s(-5)} ${s(-4)} ${s(-2)}`);
        rightEye.setAttribute("d", `M ${s(4)} ${s(-2)} Q ${s(6)} ${s(-5)} ${s(8)} ${s(-2)}`);
        mouth.setAttribute("d", `M ${s(-4.5)} ${s(4.2)} Q ${s(0)} ${s(8.2)} ${s(4.5)} ${s(4.2)}`);
        sweat.setAttribute("opacity", "0");
      } else if (mood < 0.7) {
        leftEye.setAttribute("d", `M ${s(-6.2)} ${s(-2.5)} L ${s(-6)} ${s(-2.3)}`);
        rightEye.setAttribute("d", `M ${s(6)} ${s(-2.5)} L ${s(6.2)} ${s(-2.3)}`);
        mouth.setAttribute("d", `M ${s(-4)} ${s(5)} L ${s(4)} ${s(5)}`);
        sweat.setAttribute("opacity", "0");
      } else {
        leftEye.setAttribute("d", `M ${s(-8.5)} ${s(-3.5)} L ${s(-4)} ${s(-1.2)}`);
        rightEye.setAttribute("d", `M ${s(8.5)} ${s(-3.5)} L ${s(4)} ${s(-1.2)}`);
        mouth.setAttribute("d", `M ${s(-4.5)} ${s(6.2)} Q ${s(-2)} ${s(4.2)} ${s(0)} ${s(6.2)} Q ${s(2)} ${s(8)} ${s(4.5)} ${s(5.5)}`);
        sweat.setAttribute("opacity", "0.95");
      }
      sleepZ.setAttribute("opacity", "0");
      blushL.setAttribute("opacity", String((0.18 + (1 - mood) * 0.38).toFixed(2)));
      blushR.setAttribute("opacity", String((0.18 + (1 - mood) * 0.38).toFixed(2)));
      return;
    }

    sweat.setAttribute("opacity", "0");
    if (mood < 0.33) {
      // Sleepy / reluctant
      leftEye.setAttribute("d", `M ${s(-8.5)} ${s(-1.5)} Q ${s(-6)} ${s(0.5)} ${s(-3.5)} ${s(-1.5)}`);
      rightEye.setAttribute("d", `M ${s(3.5)} ${s(-1.5)} Q ${s(6)} ${s(0.5)} ${s(8.5)} ${s(-1.5)}`);
      mouth.setAttribute("d", `M ${s(-3.5)} ${s(6.4)} Q ${s(0)} ${s(4.1)} ${s(3.5)} ${s(6.4)}`);
      sleepZ.setAttribute("opacity", mode === "energy" ? "0.85" : "0");
      blushL.setAttribute("opacity", "0.35");
      blushR.setAttribute("opacity", "0.35");
    } else if (mood < 0.68) {
      // Calm neutral
      leftEye.setAttribute("d", `M ${s(-6.2)} ${s(-2.4)} L ${s(-6)} ${s(-1.4)}`);
      rightEye.setAttribute("d", `M ${s(6)} ${s(-2.4)} L ${s(6.2)} ${s(-1.4)}`);
      mouth.setAttribute("d", `M ${s(-3.5)} ${s(4.8)} Q ${s(0)} ${s(6.4)} ${s(3.5)} ${s(4.8)}`);
      sleepZ.setAttribute("opacity", "0");
      blushL.setAttribute("opacity", "0.32");
      blushR.setAttribute("opacity", "0.32");
    } else {
      // Bright / energized / excited
      leftEye.setAttribute("d", `M ${s(-8.2)} ${s(-1.5)} Q ${s(-6)} ${s(-5.2)} ${s(-3.8)} ${s(-1.5)}`);
      rightEye.setAttribute("d", `M ${s(3.8)} ${s(-1.5)} Q ${s(6)} ${s(-5.2)} ${s(8.2)} ${s(-1.5)}`);
      mouth.setAttribute("d", `M ${s(-5)} ${s(3.8)} Q ${s(0)} ${s(9.2)} ${s(5)} ${s(3.8)}`);
      sleepZ.setAttribute("opacity", "0");
      blushL.setAttribute("opacity", "0.6");
      blushR.setAttribute("opacity", "0.6");
    }
  };

  return { leftEye, rightEye, mouth, blushL, blushR, sleepZ, sweat, update };
}

/**
 * 01 · DIAL — Hand-drawn circular knob with continuous expression face + battery/score readout.
 */
function mountDialWidget(container: HTMLElement, opts: TactileWidgetOptions): TactileControlHandle {
  const min = opts.kind === "bipolar" ? -100 : 0;
  const max = 100;
  const step = opts.step ?? 5;
  const seed = opts.seed ?? 11;
  let currentValue = opts.initialValue;
  const accent = accentColorVar(opts.accent);
  const exprMode = opts.expressionMode ?? "energy";

  const root = container.createDiv({ cls: "bsb-widget bsb-widget-dial" });
  setupAria(root, opts.ariaLabel, min, max);

  const stage = root.createDiv({ cls: "bsb-dial-stage" });
  const svg = createSvgEl("svg", {
    viewBox: "0 0 116 116",
    class: "bsb-dial-svg",
    "aria-hidden": "true",
  });
  stage.appendChild(svg);

  // Outer ticks (12 radial ticks)
  const ticksG = createSvgEl("g", {});
  const tickLines: SVGLineElement[] = [];
  for (let i = 0; i <= 10; i++) {
    const deg = 135 + (i / 10) * 270;
    const rad = (deg * Math.PI) / 180;
    const x1 = 58 + Math.cos(rad) * 47;
    const y1 = 58 + Math.sin(rad) * 47;
    const x2 = 58 + Math.cos(rad) * (i % 5 === 0 ? 54 : 51.5);
    const y2 = 58 + Math.sin(rad) * (i % 5 === 0 ? 54 : 51.5);
    const line = createSvgEl("line", {
      x1: x1.toFixed(1),
      y1: y1.toFixed(1),
      x2: x2.toFixed(1),
      y2: y2.toFixed(1),
      stroke: "var(--bsb-ink-faint)",
      "stroke-width": i % 5 === 0 ? "1.8" : "1.2",
      "stroke-linecap": "round",
    });
    tickLines.push(line);
    ticksG.appendChild(line);
  }
  svg.appendChild(ticksG);

  const bgArc = createSvgEl("path", {
    fill: "none",
    stroke: "var(--bsb-track)",
    "stroke-width": "7",
    "stroke-linecap": "round",
  });
  const activeArc = createSvgEl("path", {
    fill: "none",
    stroke: accent,
    "stroke-width": "7.5",
    "stroke-linecap": "round",
  });
  const knobShadow = createSvgEl("path", {
    fill: "var(--bsb-shadow)",
  });
  const knobBody = createSvgEl("path", {
    fill: "var(--bsb-surface)",
    stroke: "var(--bsb-ink)",
    "stroke-width": "2",
  });
  const knobTint = createSvgEl("circle", {
    cx: "58",
    cy: "58",
    r: "29",
    fill: accent,
    opacity: "0.22",
  });
  const indicatorDot = createSvgEl("circle", {
    r: "3.8",
    fill: accent,
    stroke: "var(--bsb-ink)",
    "stroke-width": "1.5",
  });

  const faceG = createSvgEl("g", { transform: "translate(58, 58)" });
  const face = buildFaceParts(faceG, 1.05);

  svg.append(bgArc, activeArc, knobShadow, knobBody, knobTint, indicatorDot, faceG);

  // Side readout (battery icon + big tabular percentage + short hint)
  const info = root.createDiv({ cls: "bsb-dial-info" });
  const battSvg = createSvgEl("svg", {
    viewBox: "0 0 42 22",
    class: "bsb-mini-battery",
    "aria-hidden": "true",
  });
  const battShell = createSvgEl("path", {
    d: wobblyRectPath(2, 3, 33, 16, 4, seed + 4, 0.4),
    fill: "var(--bsb-surface)",
    stroke: "var(--bsb-ink)",
    "stroke-width": "1.8",
  });
  const battCap = createSvgEl("rect", {
    x: "35.5",
    y: "7.5",
    width: "4",
    height: "7",
    rx: "1.5",
    fill: "var(--bsb-ink)",
  });
  const battFill = createSvgEl("rect", {
    x: "5",
    y: "6",
    width: "0",
    height: "10",
    rx: "2",
    fill: accent,
  });
  battSvg.append(battShell, battCap, battFill);
  info.appendChild(battSvg);

  const bigNum = info.createDiv({ cls: "bsb-big-num" });
  const hintText = info.createDiv({ cls: "bsb-widget-subhint" });

  let boilFrame = 0;

  const displayPercentFromNorm = (norm: number): number => {
    const pct = opts.invertDisplayPercent ? 1 - norm : norm;
    return Math.round(clamp(pct, 0, 1) * 100);
  };

  const renderFrame = (animNorm: number, vel: number) => {
    const isUnset = currentValue === null;
    const norm = clamp(animNorm, 0, 1);
    const visualRatio = opts.invertDisplayPercent ? 1 - norm : norm;
    const fSeed = seed + boilFrame * 13;

    bgArc.setAttribute("d", wobblyArcPath(58, 58, 40, 135, 405, fSeed, 0.45));
    knobShadow.setAttribute("d", wobblyCirclePath(59.5, 61, 31, fSeed + 2, 0.55));
    knobBody.setAttribute("d", wobblyCirclePath(58, 58, 31, fSeed + 3, 0.65));

    const endDeg = 135 + Math.max(0.02, visualRatio) * 270;
    if (isUnset) {
      activeArc.setAttribute("opacity", "0");
    } else {
      activeArc.setAttribute("opacity", "1");
      activeArc.setAttribute("d", wobblyArcPath(58, 58, 40, 135, endDeg, fSeed + 5, 0.4));
    }

    const angleRad = ((135 + visualRatio * 270) * Math.PI) / 180;
    indicatorDot.setAttribute("cx", (58 + Math.cos(angleRad) * 24).toFixed(1));
    indicatorDot.setAttribute("cy", (58 + Math.sin(angleRad) * 24).toFixed(1));
    indicatorDot.setAttribute("opacity", isUnset ? "0.35" : "1");

    const tilt = clamp(vel * 8, -10, 10);
    faceG.setAttribute("transform", `translate(58, 58) rotate(${tilt.toFixed(1)})`);
    face.update(visualRatio, exprMode, isUnset);
    knobTint.setAttribute("opacity", isUnset ? "0.08" : (0.14 + visualRatio * 0.24).toFixed(2));

    // Battery bar & big number
    battFill.setAttribute("width", isUnset ? "0" : (27 * visualRatio).toFixed(1));
    const pct = displayPercentFromNorm(norm);
    bigNum.setText(isUnset ? "--%" : `${pct}%`);

    if (isUnset) {
      hintText.setText("轻拖旋钮记录");
    } else if (visualRatio <= 0.3) {
      hintText.setText(opts.invertDisplayPercent ? opts.rightLabel : opts.leftLabel);
    } else if (visualRatio >= 0.7) {
      hintText.setText(opts.invertDisplayPercent ? opts.leftLabel : opts.rightLabel);
    } else {
      hintText.setText(opts.centerLabel ?? "平衡");
    }
  };

  const initialNorm = currentValue === null ? 0.5 : toNorm(currentValue, min, max);
  const spring = new SpringAnimator(initialNorm, { stiffness: 260, damping: 18 }, (val, vel) => {
    renderFrame(val, vel);
  });
  const boil = new HoverBoilController((frame) => {
    boilFrame = frame;
    renderFrame(spring.getValue(), spring.getVelocity());
  });

  const applyValue = (next: number, commit: boolean, impulse = 0) => {
    const changed = next !== currentValue;
    currentValue = next;
    updateAriaVal(root, next);
    spring.setTarget(toNorm(next, min, max), impulse);
    if (changed) opts.onInput(next);
    if (commit) opts.onCommit?.(next);
  };

  let dragging = false;
  let dragStartX = 0;
  let dragStartNorm = 0.5;
  let lastClientX = 0;
  let moved = false;

  const valueFromPointerX = (clientX: number, rect: DOMRect): number => {
    const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const mapped = opts.invertDisplayPercent ? 1 - ratio : ratio;
    return snapValue(min + mapped * (max - min), min, max, step);
  };

  stage.addEventListener("pointerenter", () => boil.setActive(true));
  stage.addEventListener("pointerleave", () => {
    if (!dragging) boil.setActive(false);
  });

  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    moved = false;
    dragStartX = e.clientX;
    lastClientX = e.clientX;
    dragStartNorm = currentValue === null ? 0.5 : toNorm(currentValue, min, max);
    stage.setPointerCapture(e.pointerId);
    boil.setActive(true);
    root.focus();
    e.preventDefault();
  });

  stage.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - dragStartX;
    const frameDx = e.clientX - lastClientX;
    lastClientX = e.clientX;
    if (Math.abs(dx) > 3) moved = true;
    const deltaNorm = (opts.invertDisplayPercent ? -dx : dx) / 140;
    const nextNorm = clamp(dragStartNorm + deltaNorm, 0, 1);
    const nextVal = snapValue(min + nextNorm * (max - min), min, max, step);
    const impulse = clamp((frameDx / 120) * (opts.invertDisplayPercent ? -2.2 : 2.2), -2.5, 2.5);
    applyValue(nextVal, false, impulse);
  });

  const endDrag = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (stage.hasPointerCapture(e.pointerId)) {
      stage.releasePointerCapture(e.pointerId);
    }
    if (!moved) {
      const rect = stage.getBoundingClientRect();
      applyValue(valueFromPointerX(e.clientX, rect), true, 1.4);
    } else if (currentValue !== null) {
      opts.onCommit?.(currentValue);
    }
    if (!stage.matches(":hover")) boil.setActive(false);
  };

  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);

  attachKeyboardSlider(root, min, max, step, () => currentValue, (v, c) => applyValue(v, c));

  updateAriaVal(root, currentValue);
  renderFrame(initialNorm, 0);

  return {
    el: root,
    setValue(value: number | null) {
      currentValue = value;
      updateAriaVal(root, value);
      if (value === null) {
        spring.setTarget(0.5);
      } else {
        spring.setTarget(toNorm(value, min, max));
      }
      renderFrame(spring.getValue(), spring.getVelocity());
    },
    destroy() {
      spring.destroy();
      boil.destroy();
    },
  };
}

/**
 * 02 · GAUGE — Hand-drawn semi-circle 3-zone arc with spring-damped ink needle.
 */
function mountGaugeWidget(container: HTMLElement, opts: TactileWidgetOptions): TactileControlHandle {
  const min = opts.kind === "bipolar" ? -100 : 0;
  const max = 100;
  const step = opts.step ?? 5;
  const seed = opts.seed ?? 23;
  let currentValue = opts.initialValue;
  const accent = accentColorVar(opts.accent);

  const root = container.createDiv({ cls: "bsb-widget bsb-widget-gauge" });
  setupAria(root, opts.ariaLabel, min, max);

  const svg = createSvgEl("svg", {
    viewBox: "0 0 220 116",
    class: "bsb-semigauge-svg",
    "aria-hidden": "true",
  });
  root.appendChild(svg);

  const segLeft = createSvgEl("path", {
    fill: "none",
    stroke: opts.kind === "unipolar" ? "var(--bsb-mint)" : "var(--bsb-mint)",
    "stroke-width": "13",
    "stroke-linecap": "butt",
    opacity: "0.78",
  });
  const segMid = createSvgEl("path", {
    fill: "none",
    stroke: "var(--bsb-butter)",
    "stroke-width": "13",
    "stroke-linecap": "butt",
    opacity: "0.86",
  });
  const segRight = createSvgEl("path", {
    fill: "none",
    stroke: "var(--bsb-peach)",
    "stroke-width": "13",
    "stroke-linecap": "butt",
    opacity: "0.82",
  });
  const outerOutline = createSvgEl("path", {
    fill: "none",
    stroke: "var(--bsb-ink)",
    "stroke-width": "1.9",
    "stroke-linecap": "round",
  });
  const innerOutline = createSvgEl("path", {
    fill: "none",
    stroke: "var(--bsb-ink)",
    "stroke-width": "1.7",
    "stroke-linecap": "round",
  });

  // Mini ticks along inner rim
  const tickG = createSvgEl("g", {});
  for (let i = 0; i <= 8; i++) {
    const deg = 180 + (i / 8) * 180;
    const rad = (deg * Math.PI) / 180;
    const r1 = 62;
    const r2 = i % 4 === 0 ? 54 : 58;
    tickG.appendChild(
      createSvgEl("line", {
        x1: (110 + Math.cos(rad) * r1).toFixed(1),
        y1: (94 + Math.sin(rad) * r1).toFixed(1),
        x2: (110 + Math.cos(rad) * r2).toFixed(1),
        y2: (94 + Math.sin(rad) * r2).toFixed(1),
        stroke: "var(--bsb-ink-faint)",
        "stroke-width": i % 4 === 0 ? "1.6" : "1.1",
        "stroke-linecap": "round",
      }),
    );
  }

  // Needle group pivoting around (110, 94)
  const needleG = createSvgEl("g", { transform: "translate(110, 94) rotate(0)" });
  const needleShadow = createSvgEl("path", {
    d: "M -3 6 L 0 -64 L 3 6 Z",
    fill: "var(--bsb-shadow)",
    transform: "translate(1.5, 2)",
  });
  const needlePath = createSvgEl("path", {
    d: "M -3.2 7 L 0 -64 L 3.2 7 Z",
    fill: accent,
    stroke: "var(--bsb-ink)",
    "stroke-width": "1.7",
    "stroke-linejoin": "round",
  });
  needleG.append(needleShadow, needlePath);

  const capShadow = createSvgEl("circle", { cx: "111", cy: "95.5", r: "8.5", fill: "var(--bsb-shadow)" });
  const cap = createSvgEl("circle", {
    cx: "110",
    cy: "94",
    r: "8.5",
    fill: "var(--bsb-butter)",
    stroke: "var(--bsb-ink)",
    "stroke-width": "1.9",
  });

  // Mini state icons at left/top/right endpoints
  const drawMiniFace = (cx: number, cy: number, kind: "low" | "mid" | "high") => {
    const g = createSvgEl("g", { transform: `translate(${cx}, ${cy})` });
    g.appendChild(
      createSvgEl("circle", {
        cx: 0,
        cy: 0,
        r: 7,
        fill: "var(--bsb-surface)",
        stroke: "var(--bsb-ink)",
        "stroke-width": "1.4",
      }),
    );
    g.appendChild(createSvgEl("circle", { cx: -2.4, cy: -1.4, r: 0.9, fill: "var(--bsb-ink)" }));
    g.appendChild(createSvgEl("circle", { cx: 2.4, cy: -1.4, r: 0.9, fill: "var(--bsb-ink)" }));
    const m =
      kind === "low"
        ? "M -2.5 2.5 L 2.5 2.5"
        : kind === "mid"
          ? "M -2.5 1.8 Q 0 4.2 2.5 1.8"
          : "M -2.8 3.2 Q 0 0.8 2.8 3.2";
    g.appendChild(
      createSvgEl("path", {
        d: m,
        fill: "none",
        stroke: "var(--bsb-ink)",
        "stroke-width": "1.3",
        "stroke-linecap": "round",
      }),
    );
    return g;
  };

  const endLeft = drawMiniFace(22, 92, "low");
  const endMid = drawMiniFace(110, 11, "mid");
  const endRight = drawMiniFace(198, 92, "high");

  svg.append(segLeft, segMid, segRight, outerOutline, innerOutline, tickG, endLeft, endMid, endRight, needleG, capShadow, cap);

  const axis = root.createDiv({ cls: "bsb-axis-labels bsb-axis-compact" });
  axis.createSpan({ cls: "bsb-axis-left", text: opts.leftLabel });
  if (opts.kind === "bipolar") {
    axis.createSpan({ cls: "bsb-axis-center", text: opts.centerLabel ?? "平衡" });
  }
  axis.createSpan({ cls: "bsb-axis-right", text: opts.rightLabel });

  let boilFrame = 0;

  const renderFrame = (animNorm: number, vel: number) => {
    const isUnset = currentValue === null;
    const norm = clamp(animNorm, 0, 1);
    const fSeed = seed + boilFrame * 11;

    segLeft.setAttribute("d", wobblyArcPath(110, 94, 70, 180, 240, fSeed, 0.35));
    segMid.setAttribute("d", wobblyArcPath(110, 94, 70, 240, 300, fSeed + 2, 0.35));
    segRight.setAttribute("d", wobblyArcPath(110, 94, 70, 300, 360, fSeed + 4, 0.35));
    outerOutline.setAttribute("d", wobblyArcPath(110, 94, 76.5, 180, 360, fSeed + 6, 0.45));
    innerOutline.setAttribute("d", wobblyArcPath(110, 94, 63.5, 180, 360, fSeed + 8, 0.45));

    const deg = -84 + norm * 168 + clamp(vel * 4, -8, 8);
    needleG.setAttribute("transform", `translate(110, 94) rotate(${deg.toFixed(1)})`);
    needlePath.setAttribute("opacity", isUnset ? "0.35" : "1");
    needleShadow.setAttribute("opacity", isUnset ? "0.18" : "0.75");
  };

  const initialNorm = currentValue === null ? 0.5 : toNorm(currentValue, min, max);
  const spring = new SpringAnimator(initialNorm, { stiffness: 210, damping: 14 }, (v, vel) => {
    renderFrame(v, vel);
  });
  const boil = new HoverBoilController((frame) => {
    boilFrame = frame;
    renderFrame(spring.getValue(), spring.getVelocity());
  });

  const applyValue = (next: number, commit: boolean, impulse = 0) => {
    const changed = next !== currentValue;
    currentValue = next;
    updateAriaVal(root, next);
    spring.setTarget(toNorm(next, min, max), impulse);
    if (changed) opts.onInput(next);
    if (commit) opts.onCommit?.(next);
  };

  let dragging = false;
  const valFromX = (clientX: number): number => {
    const rect = svg.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left - rect.width * 0.12) / Math.max(1, rect.width * 0.76), 0, 1);
    return snapValue(min + ratio * (max - min), min, max, step);
  };

  svg.addEventListener("pointerenter", () => boil.setActive(true));
  svg.addEventListener("pointerleave", () => {
    if (!dragging) boil.setActive(false);
  });
  svg.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    svg.setPointerCapture(e.pointerId);
    boil.setActive(true);
    applyValue(valFromX(e.clientX), false, 0.9);
    root.focus();
    e.preventDefault();
  });
  svg.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    applyValue(valFromX(e.clientX), false);
  });
  const endDrag = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
    const next = valFromX(e.clientX);
    applyValue(next, true);
    if (!svg.matches(":hover")) boil.setActive(false);
  };
  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);

  attachKeyboardSlider(root, min, max, step, () => currentValue, (v, c) => applyValue(v, c));

  updateAriaVal(root, currentValue);
  renderFrame(initialNorm, 0);

  return {
    el: root,
    setValue(value: number | null) {
      currentValue = value;
      updateAriaVal(root, value);
      spring.setTarget(value === null ? 0.5 : toNorm(value, min, max));
      renderFrame(spring.getValue(), spring.getVelocity());
    },
    destroy() {
      spring.destroy();
      boil.destroy();
    },
  };
}

/**
 * 03 · TUBE — Vertical capsule gauge with spring liquid level & velocity-driven meniscus wave.
 */
function mountCapsuleWidget(container: HTMLElement, opts: TactileWidgetOptions): TactileControlHandle {
  const min = opts.kind === "bipolar" ? -100 : 0;
  const max = 100;
  const step = opts.step ?? 5;
  const seed = opts.seed ?? 37;
  let currentValue = opts.initialValue;
  const accent = accentColorVar(opts.accent);
  const clipId = nextUid("capsule-clip");

  const root = container.createDiv({ cls: "bsb-widget bsb-widget-capsule" });
  setupAria(root, opts.ariaLabel, min, max);

  const stage = root.createDiv({ cls: "bsb-capsule-stage" });
  const svg = createSvgEl("svg", {
    viewBox: "0 0 84 112",
    class: "bsb-capsule-svg",
    "aria-hidden": "true",
  });
  stage.appendChild(svg);

  const defs = createSvgEl("defs", {});
  const clipPath = createSvgEl("clipPath", { id: clipId });
  const clipShape = createSvgEl("rect", {
    x: "17",
    y: "12",
    width: "40",
    height: "88",
    rx: "20",
  });
  clipPath.appendChild(clipShape);
  defs.appendChild(clipPath);
  svg.appendChild(defs);

  const shadow = createSvgEl("path", { fill: "var(--bsb-shadow)" });
  const glassBg = createSvgEl("path", { fill: "var(--bsb-surface)" });

  const liquidGroup = createSvgEl("g", { "clip-path": `url(#${clipId})` });
  const liquidWaveBack = createSvgEl("path", { fill: accent, opacity: "0.42" });
  const liquidWaveFront = createSvgEl("path", { fill: accent, opacity: "0.86" });
  const bubble1 = createSvgEl("circle", { cx: "30", cy: "82", r: "2.4", fill: "var(--bsb-surface)", opacity: "0.65" });
  const bubble2 = createSvgEl("circle", { cx: "42", cy: "70", r: "1.7", fill: "var(--bsb-surface)", opacity: "0.55" });
  liquidGroup.append(liquidWaveBack, liquidWaveFront, bubble1, bubble2);

  const glassHighlight = createSvgEl("path", {
    d: "M 24 24 L 24 80",
    stroke: "var(--bsb-surface)",
    "stroke-width": "3.2",
    "stroke-linecap": "round",
    opacity: "0.6",
  });
  const glassOutline = createSvgEl("path", {
    fill: "none",
    stroke: "var(--bsb-ink)",
    "stroke-width": "2",
  });

  // Graduation ticks on the right side
  const tickG = createSvgEl("g", {});
  for (let i = 0; i <= 4; i++) {
    const y = 18 + (i / 4) * 76;
    tickG.appendChild(
      createSvgEl("line", {
        x1: "63",
        y1: y.toFixed(1),
        x2: i % 2 === 0 ? "74" : "70",
        y2: y.toFixed(1),
        stroke: "var(--bsb-ink-faint)",
        "stroke-width": i % 2 === 0 ? "1.8" : "1.3",
        "stroke-linecap": "round",
      }),
    );
  }

  svg.append(shadow, glassBg, liquidGroup, glassHighlight, glassOutline, tickG);

  const info = root.createDiv({ cls: "bsb-capsule-info" });
  const iconPill = info.createDiv({ cls: "bsb-capsule-dot" });
  iconPill.style.background = accent;
  const bigNum = info.createDiv({ cls: "bsb-big-num" });
  const hintText = info.createDiv({ cls: "bsb-widget-subhint" });

  let boilFrame = 0;

  const renderFrame = (animNorm: number, vel: number) => {
    const isUnset = currentValue === null;
    const norm = clamp(animNorm, 0, 1);
    const fSeed = seed + boilFrame * 17;

    shadow.setAttribute("d", wobblyRectPath(19.5, 14.5, 40, 88, 20, fSeed + 1, 0.55));
    glassBg.setAttribute("d", wobblyRectPath(17, 12, 40, 88, 20, fSeed, 0.55));
    glassOutline.setAttribute("d", wobblyRectPath(17, 12, 40, 88, 20, fSeed, 0.55));

    const fillLevel = isUnset ? 0.08 : norm;
    const topY = 100 - fillLevel * 86;
    const slosh = clamp(vel * 16, -12, 12);

    const waveFront = `M 14 ${(topY - slosh * 0.5).toFixed(1)} Q 37 ${(topY + slosh * 1.15).toFixed(1)} 60 ${(topY + slosh * 0.35).toFixed(1)} L 60 106 L 14 106 Z`;
    const waveBack = `M 14 ${(topY + slosh * 0.35 - 3).toFixed(1)} Q 37 ${(topY - slosh * 0.9 - 2).toFixed(1)} 60 ${(topY - slosh * 0.35 - 3).toFixed(1)} L 60 106 L 14 106 Z`;
    liquidWaveFront.setAttribute("d", waveFront);
    liquidWaveBack.setAttribute("d", waveBack);
    liquidWaveFront.setAttribute("opacity", isUnset ? "0.22" : "0.86");
    liquidWaveBack.setAttribute("opacity", isUnset ? "0.14" : "0.42");

    bubble1.setAttribute("opacity", !isUnset && fillLevel > 0.2 ? "0.65" : "0");
    bubble2.setAttribute("opacity", !isUnset && fillLevel > 0.42 ? "0.55" : "0");
    bubble1.setAttribute("cy", clamp(topY + 18, 26, 92).toFixed(1));
    bubble2.setAttribute("cy", clamp(topY + 32, 34, 94).toFixed(1));

    const pct = Math.round(norm * 100);
    bigNum.setText(isUnset ? "--%" : `${pct}%`);
    if (isUnset) {
      hintText.setText("上下拖动刻度管");
    } else if (norm <= 0.25) {
      hintText.setText(opts.leftLabel);
    } else if (norm >= 0.7) {
      hintText.setText(opts.rightLabel);
    } else {
      hintText.setText(opts.centerLabel ?? "中等水位");
    }
  };

  const initialNorm = currentValue === null ? 0.1 : toNorm(currentValue, min, max);
  const spring = new SpringAnimator(initialNorm, { stiffness: 190, damping: 12 }, (v, vel) => {
    renderFrame(v, vel);
  });
  const boil = new HoverBoilController((frame) => {
    boilFrame = frame;
    renderFrame(spring.getValue(), spring.getVelocity());
  });

  const applyValue = (next: number, commit: boolean, impulse = 0) => {
    const changed = next !== currentValue;
    currentValue = next;
    updateAriaVal(root, next);
    spring.setTarget(toNorm(next, min, max), impulse);
    if (changed) opts.onInput(next);
    if (commit) opts.onCommit?.(next);
  };

  let dragging = false;
  const valFromY = (clientY: number): number => {
    const rect = svg.getBoundingClientRect();
    const usableTop = rect.top + rect.height * 0.11;
    const usableH = Math.max(1, rect.height * 0.78);
    const ratio = 1 - clamp((clientY - usableTop) / usableH, 0, 1);
    return snapValue(min + ratio * (max - min), min, max, step);
  };

  stage.addEventListener("pointerenter", () => boil.setActive(true));
  stage.addEventListener("pointerleave", () => {
    if (!dragging) boil.setActive(false);
  });
  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    stage.setPointerCapture(e.pointerId);
    boil.setActive(true);
    applyValue(valFromY(e.clientY), false, 1.2);
    root.focus();
    e.preventDefault();
  });
  stage.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    applyValue(valFromY(e.clientY), false);
  });
  const endDrag = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (stage.hasPointerCapture(e.pointerId)) stage.releasePointerCapture(e.pointerId);
    applyValue(valFromY(e.clientY), true);
    if (!stage.matches(":hover")) boil.setActive(false);
  };
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);

  attachKeyboardSlider(root, min, max, step, () => currentValue, (v, c) => applyValue(v, c));

  updateAriaVal(root, currentValue);
  renderFrame(initialNorm, 0);

  return {
    el: root,
    setValue(value: number | null) {
      currentValue = value;
      updateAriaVal(root, value);
      spring.setTarget(value === null ? 0.1 : toNorm(value, min, max));
      renderFrame(spring.getValue(), spring.getVelocity());
    },
    destroy() {
      spring.destroy();
      boil.destroy();
    },
  };
}

/**
 * 04 · RADIO — Segmented jelly pill bar with spring-sliding indicator + mini wave equalizer.
 */
function mountRadioWidget(container: HTMLElement, opts: TactileWidgetOptions): TactileControlHandle {
  const min = opts.kind === "bipolar" ? -100 : 0;
  const max = 100;
  const step = opts.step ?? 5;
  let currentValue = opts.initialValue;
  const accent = accentColorVar(opts.accent);
  const stops =
    opts.radioStops ??
    [
      { value: -100, label: "别打扰" },
      { value: -50, label: "轻提醒" },
      { value: 0, label: "商量" },
      { value: 50, label: "推进" },
      { value: 100, label: "接管" },
    ];

  const root = container.createDiv({ cls: "bsb-widget bsb-widget-radio" });
  setupAria(root, opts.ariaLabel, min, max);

  const track = root.createDiv({ cls: "bsb-radio-track" });
  const thumb = track.createDiv({ cls: "bsb-radio-thumb" });
  thumb.style.background = accent;

  const stopBtns: HTMLButtonElement[] = [];
  for (const s of stops) {
    const btn = track.createEl("button", {
      type: "button",
      cls: "bsb-radio-stop",
      text: s.label,
      attr: { tabindex: "-1" },
    });
    stopBtns.push(btn);
  }

  // Mini signal equalizer row inspired by reference "05 今日BGM"
  const eqRow = root.createDiv({ cls: "bsb-radio-eq-row" });
  const barsWrap = eqRow.createDiv({ cls: "bsb-radio-bars", attr: { "aria-hidden": "true" } });
  const barEls: HTMLSpanElement[] = [];
  for (let i = 0; i < 6; i++) {
    const bar = barsWrap.createSpan({ cls: "bsb-radio-bar" });
    bar.style.background = accent;
    barEls.push(bar);
  }
  const eqCaption = eqRow.createSpan({ cls: "bsb-radio-caption" });

  const renderFrame = (animIndex: number, vel: number) => {
    const isUnset = currentValue === null;
    const count = stops.length;
    const clampedIdx = clamp(animIndex, 0, count - 1);
    const stretch = 1 + Math.min(0.22, Math.abs(vel) * 0.06);

    thumb.style.width = `calc((100% - 6px) / ${count})`;
    thumb.style.opacity = isUnset ? "0" : "1";
    thumb.style.transform = `translate3d(${(clampedIdx * 100).toFixed(2)}%, 0, 0) scaleX(${stretch.toFixed(3)})`;

    const activeIdx = Math.round(clampedIdx);
    stopBtns.forEach((btn, i) => {
      btn.classList.toggle("is-active", !isUnset && i === activeIdx);
    });

    const norm = isUnset ? 0 : toNorm(currentValue ?? 0, min, max);
    barEls.forEach((bar, i) => {
      const wave = 0.45 + 0.55 * Math.sin(norm * Math.PI * 1.6 + i * 0.9);
      const h = isUnset ? 3 : Math.round(4 + norm * 11 * Math.abs(wave));
      bar.style.height = `${h}px`;
      bar.style.opacity = isUnset ? "0.28" : "0.9";
    });

    if (isUnset) {
      eqCaption.setText("点选档位或左右拖动");
    } else {
      const nearest = stops[clamp(activeIdx, 0, count - 1)];
      const sign = currentValue! > 0 && min < 0 ? `+${currentValue}` : String(currentValue);
      eqCaption.setText(`当前：${nearest.label}（${sign}）`);
    }
  };

  const valToIndex = (val: number): number => {
    const norm = toNorm(val, min, max);
    return norm * (stops.length - 1);
  };

  const initialIdx = currentValue === null ? Math.floor(stops.length / 2) : valToIndex(currentValue);
  const spring = new SpringAnimator(initialIdx, { stiffness: 280, damping: 20 }, (v, vel) => {
    renderFrame(v, vel);
  });

  const applyValue = (next: number, commit: boolean) => {
    const changed = next !== currentValue;
    currentValue = next;
    updateAriaVal(root, next);
    spring.setTarget(valToIndex(next));
    if (changed) opts.onInput(next);
    if (commit) opts.onCommit?.(next);
  };

  let dragging = false;
  let moved = false;
  let startX = 0;

  const valFromX = (clientX: number): number => {
    const rect = track.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    return snapValue(min + ratio * (max - min), min, max, step);
  };

  stopBtns.forEach((btn, i) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (moved) return;
      applyValue(stops[i].value, true);
      root.focus();
    });
  });

  track.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    moved = false;
    startX = e.clientX;
    track.setPointerCapture(e.pointerId);
    root.focus();
  });
  track.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    if (Math.abs(e.clientX - startX) > 6) {
      moved = true;
      applyValue(valFromX(e.clientX), false);
    }
  });
  const endDrag = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (track.hasPointerCapture(e.pointerId)) track.releasePointerCapture(e.pointerId);
    if (moved) {
      const next = valFromX(e.clientX);
      applyValue(next, true);
      window.setTimeout(() => {
        moved = false;
      }, 0);
    }
  };
  track.addEventListener("pointerup", endDrag);
  track.addEventListener("pointercancel", endDrag);

  attachKeyboardSlider(root, min, max, step, () => currentValue, (v, c) => applyValue(v, c));

  updateAriaVal(root, currentValue);
  renderFrame(initialIdx, 0);

  return {
    el: root,
    setValue(value: number | null) {
      currentValue = value;
      updateAriaVal(root, value);
      spring.setTarget(value === null ? Math.floor(stops.length / 2) : valToIndex(value));
      renderFrame(spring.getValue(), spring.getVelocity());
    },
    destroy() {
      spring.destroy();
    },
  };
}

/**
 * 05 · TOGGLE — Chunky jelly oval switch track with expression face inside the puck.
 */
function mountToggleWidget(container: HTMLElement, opts: TactileWidgetOptions): TactileControlHandle {
  const min = opts.kind === "bipolar" ? -100 : 0;
  const max = 100;
  const step = opts.step ?? 5;
  const seed = opts.seed ?? 53;
  let currentValue = opts.initialValue;
  const accent = accentColorVar(opts.accent);
  const exprMode = opts.expressionMode ?? "friction";

  const root = container.createDiv({ cls: "bsb-widget bsb-widget-toggle" });
  setupAria(root, opts.ariaLabel, min, max);

  const svg = createSvgEl("svg", {
    viewBox: "0 0 216 70",
    class: "bsb-toggle-svg",
    "aria-hidden": "true",
  });
  root.appendChild(svg);

  const trackShadow = createSvgEl("path", { fill: "var(--bsb-shadow)" });
  const trackBody = createSvgEl("path", {
    fill: accent,
    stroke: "var(--bsb-ink)",
    "stroke-width": "2",
    opacity: "0.35",
  });
  const trackLabelLeft = createSvgEl("text", {
    x: "36",
    y: "40",
    "text-anchor": "middle",
    fill: "var(--bsb-ink-muted)",
    "font-size": "10",
    "font-weight": "700",
    "font-family": "var(--font-monospace)",
  });
  trackLabelLeft.textContent = opts.kind === "bipolar" ? "LOW" : "OFF";
  const trackLabelRight = createSvgEl("text", {
    x: "180",
    y: "40",
    "text-anchor": "middle",
    fill: "var(--bsb-ink-muted)",
    "font-size": "10",
    "font-weight": "700",
    "font-family": "var(--font-monospace)",
  });
  trackLabelRight.textContent = opts.kind === "bipolar" ? "MAX" : "ON";

  const thumbG = createSvgEl("g", { transform: "translate(38, 35)" });
  const thumbShadow = createSvgEl("path", { fill: "var(--bsb-shadow)" });
  const thumbBody = createSvgEl("path", {
    fill: "var(--bsb-surface)",
    stroke: "var(--bsb-ink)",
    "stroke-width": "2",
  });
  const faceG = createSvgEl("g", {});
  const face = buildFaceParts(faceG, 0.92);
  thumbG.append(thumbShadow, thumbBody, faceG);

  svg.append(trackShadow, trackBody, trackLabelLeft, trackLabelRight, thumbG);

  const axis = root.createDiv({ cls: "bsb-axis-labels bsb-axis-compact" });
  axis.createSpan({ cls: "bsb-axis-left", text: opts.leftLabel });
  if (opts.kind === "bipolar") {
    axis.createSpan({ cls: "bsb-axis-center", text: opts.centerLabel ?? "平衡" });
  }
  axis.createSpan({ cls: "bsb-axis-right", text: opts.rightLabel });

  let boilFrame = 0;

  const renderFrame = (animNorm: number, vel: number) => {
    const isUnset = currentValue === null;
    const norm = clamp(animNorm, 0, 1);
    const fSeed = seed + boilFrame * 19;

    trackShadow.setAttribute("d", wobblyRectPath(12, 13, 196, 48, 24, fSeed + 1, 0.65));
    trackBody.setAttribute("d", wobblyRectPath(10, 10, 196, 48, 24, fSeed, 0.65));
    trackBody.setAttribute("opacity", isUnset ? "0.14" : (0.22 + norm * 0.48).toFixed(2));

    const cx = 42 + norm * 132;
    const stretch = 1 + clamp(Math.abs(vel) * 0.08, 0, 0.18);
    const squash = 1 / Math.sqrt(stretch);
    thumbShadow.setAttribute("d", wobblyRectPath(-24, -17, 50, 38, 19, fSeed + 3, 0.45));
    thumbBody.setAttribute("d", wobblyRectPath(-25, -19, 50, 38, 19, fSeed + 2, 0.45));
    thumbG.setAttribute(
      "transform",
      `translate(${cx.toFixed(1)}, 34) scale(${stretch.toFixed(3)}, ${squash.toFixed(3)})`,
    );

    face.update(norm, exprMode, isUnset);
    trackLabelLeft.setAttribute("opacity", norm < 0.25 && !isUnset ? "0" : "0.75");
    trackLabelRight.setAttribute("opacity", norm > 0.75 && !isUnset ? "0" : "0.75");
  };

  const initialNorm = currentValue === null ? 0.5 : toNorm(currentValue, min, max);
  const spring = new SpringAnimator(initialNorm, { stiffness: 260, damping: 16 }, (v, vel) => {
    renderFrame(v, vel);
  });
  const boil = new HoverBoilController((frame) => {
    boilFrame = frame;
    renderFrame(spring.getValue(), spring.getVelocity());
  });

  const applyValue = (next: number, commit: boolean, impulse = 0) => {
    const changed = next !== currentValue;
    currentValue = next;
    updateAriaVal(root, next);
    spring.setTarget(toNorm(next, min, max), impulse);
    if (changed) opts.onInput(next);
    if (commit) opts.onCommit?.(next);
  };

  let dragging = false;
  const valFromX = (clientX: number): number => {
    const rect = svg.getBoundingClientRect();
    const usableLeft = rect.left + rect.width * 0.14;
    const usableW = Math.max(1, rect.width * 0.72);
    const ratio = clamp((clientX - usableLeft) / usableW, 0, 1);
    return snapValue(min + ratio * (max - min), min, max, step);
  };

  svg.addEventListener("pointerenter", () => boil.setActive(true));
  svg.addEventListener("pointerleave", () => {
    if (!dragging) boil.setActive(false);
  });
  svg.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    svg.setPointerCapture(e.pointerId);
    boil.setActive(true);
    applyValue(valFromX(e.clientX), false, 1.4);
    root.focus();
    e.preventDefault();
  });
  svg.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    applyValue(valFromX(e.clientX), false);
  });
  const endDrag = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
    applyValue(valFromX(e.clientX), true);
    if (!svg.matches(":hover")) boil.setActive(false);
  };
  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);

  attachKeyboardSlider(root, min, max, step, () => currentValue, (v, c) => applyValue(v, c));

  updateAriaVal(root, currentValue);
  renderFrame(initialNorm, 0);

  return {
    el: root,
    setValue(value: number | null) {
      currentValue = value;
      updateAriaVal(root, value);
      spring.setTarget(value === null ? 0.5 : toNorm(value, min, max));
      renderFrame(spring.getValue(), spring.getVelocity());
    },
    destroy() {
      spring.destroy();
      boil.destroy();
    },
  };
}

/**
 * JELLY — Compact spring-driven hand-drawn slider puck for dual-polar & quota cards.
 */
function mountJellyWidget(container: HTMLElement, opts: TactileWidgetOptions): TactileControlHandle {
  const min = opts.kind === "bipolar" ? -100 : 0;
  const max = 100;
  const step = opts.step ?? 5;
  let currentValue = opts.initialValue;
  const accent = accentColorVar(opts.accent);

  const root = container.createDiv({ cls: "bsb-widget bsb-widget-jelly" });
  setupAria(root, opts.ariaLabel, min, max);

  const track = root.createDiv({ cls: "bsb-jelly-track" });
  track.createDiv({ cls: "bsb-jelly-rail" });
  const fill = track.createDiv({ cls: "bsb-jelly-fill" });
  fill.style.background = accent;

  const tickPcts = opts.kind === "bipolar" ? [0, 25, 50, 75, 100] : [0, 50, 100];
  for (const pct of tickPcts) {
    const tick = track.createSpan({
      cls: opts.kind === "bipolar" && pct === 50 ? "bsb-jelly-tick is-center" : "bsb-jelly-tick",
    });
    tick.style.left = `${pct}%`;
  }

  const thumb = track.createDiv({ cls: "bsb-jelly-thumb" });
  thumb.style.background = accent;

  const axis = root.createDiv({ cls: "bsb-axis-labels bsb-axis-compact" });
  axis.createSpan({ cls: "bsb-axis-left", text: opts.leftLabel });
  if (opts.kind === "bipolar") {
    axis.createSpan({ cls: "bsb-axis-center", text: opts.centerLabel ?? "平衡" });
  }
  axis.createSpan({ cls: "bsb-axis-right", text: opts.rightLabel });

  const renderFrame = (animNorm: number, vel: number) => {
    const isUnset = currentValue === null;
    const norm = clamp(animNorm, 0, 1);
    const pct = norm * 100;
    const stretch = 1 + Math.min(0.28, Math.abs(vel) * 0.14);
    const squash = 1 / Math.sqrt(stretch);

    thumb.style.left = `${pct.toFixed(2)}%`;
    thumb.style.transform = `translate(-50%, -50%) scale(${stretch.toFixed(3)}, ${squash.toFixed(3)})`;
    thumb.classList.toggle("is-unset", isUnset);

    if (isUnset) {
      fill.style.left = "0%";
      fill.style.width = "0%";
      return;
    }

    if (opts.kind === "bipolar") {
      if (pct >= 50) {
        fill.style.left = "50%";
        fill.style.width = `${Math.max(0, pct - 50).toFixed(2)}%`;
      } else {
        fill.style.left = `${pct.toFixed(2)}%`;
        fill.style.width = `${Math.max(0, 50 - pct).toFixed(2)}%`;
      }
    } else {
      fill.style.left = "0%";
      fill.style.width = `${pct.toFixed(2)}%`;
    }
  };

  const initialNorm = currentValue === null ? 0.5 : toNorm(currentValue, min, max);
  const spring = new SpringAnimator(initialNorm, { stiffness: 320, damping: 18 }, (v, vel) => {
    renderFrame(v, vel);
  });

  const applyValue = (next: number, commit: boolean, impulse = 0) => {
    const changed = next !== currentValue;
    currentValue = next;
    updateAriaVal(root, next);
    spring.setTarget(toNorm(next, min, max), impulse);
    if (changed) opts.onInput(next);
    if (commit) opts.onCommit?.(next);
  };

  let dragging = false;
  const valFromX = (clientX: number): number => {
    const rect = track.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    return snapValue(min + ratio * (max - min), min, max, step);
  };

  track.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    track.setPointerCapture(e.pointerId);
    applyValue(valFromX(e.clientX), false, 1.2);
    root.focus();
    e.preventDefault();
  });
  track.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    applyValue(valFromX(e.clientX), false);
  });
  const endDrag = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (track.hasPointerCapture(e.pointerId)) track.releasePointerCapture(e.pointerId);
    applyValue(valFromX(e.clientX), true);
  };
  track.addEventListener("pointerup", endDrag);
  track.addEventListener("pointercancel", endDrag);

  attachKeyboardSlider(root, min, max, step, () => currentValue, (v, c) => applyValue(v, c));

  updateAriaVal(root, currentValue);
  renderFrame(initialNorm, 0);

  return {
    el: root,
    setValue(value: number | null) {
      currentValue = value;
      updateAriaVal(root, value);
      spring.setTarget(value === null ? 0.5 : toNorm(value, min, max));
      renderFrame(spring.getValue(), spring.getVelocity());
    },
    destroy() {
      spring.destroy();
    },
  };
}

/**
 * Dispatcher for all 6 semantic tactile spring widgets.
 */
export function mountTactileWidget(
  container: HTMLElement,
  options: TactileWidgetOptions,
): TactileControlHandle {
  switch (options.widgetType) {
    case "dial":
      return mountDialWidget(container, options);
    case "gauge":
      return mountGaugeWidget(container, options);
    case "capsule":
      return mountCapsuleWidget(container, options);
    case "radio":
      return mountRadioWidget(container, options);
    case "toggle":
      return mountToggleWidget(container, options);
    case "jelly":
    default:
      return mountJellyWidget(container, options);
  }
}

/**
 * 04 · BUTTON — Chunky 3D coral push-button on a hand-drawn base plate ("盖章记一笔").
 */
export function mountPushStampButton(
  container: HTMLElement,
  options: PushStampOptions,
): PushStampHandle {
  const btn = container.createEl("button", {
    type: "button",
    cls: "bsb-stamp-btn",
    attr: { "aria-label": options.label },
  });

  const svg = createSvgEl("svg", {
    viewBox: "0 0 212 104",
    class: "bsb-stamp-svg",
    "aria-hidden": "true",
  });
  btn.appendChild(svg);

  // Base plate shadow & rim
  const plateShadow = createSvgEl("ellipse", {
    cx: "107",
    cy: "76",
    rx: "86",
    ry: "20",
    fill: "var(--bsb-shadow)",
  });
  const plateBase = createSvgEl("ellipse", {
    cx: "106",
    cy: "72",
    rx: "86",
    ry: "20",
    fill: "var(--bsb-surface)",
    stroke: "var(--bsb-ink)",
    "stroke-width": "2",
  });

  // Pushable cylindrical cap group
  const capGroup = createSvgEl("g", { transform: "translate(0, 0)" });
  const sideBody = createSvgEl("path", {
    fill: "var(--bsb-peach-deep)",
    stroke: "var(--bsb-ink)",
    "stroke-width": "2",
    "stroke-linejoin": "round",
  });
  const topFace = createSvgEl("ellipse", {
    cx: "106",
    cy: "41",
    rx: "66",
    ry: "22",
    fill: "var(--bsb-peach)",
    stroke: "var(--bsb-ink)",
    "stroke-width": "2",
  });
  const highlightArc = createSvgEl("path", {
    d: "M 58 34 Q 84 22 126 24",
    fill: "none",
    stroke: "var(--bsb-surface)",
    "stroke-width": "3.2",
    "stroke-linecap": "round",
    opacity: "0.7",
  });
  const textShadow = createSvgEl("text", {
    x: "106",
    y: "46.5",
    "text-anchor": "middle",
    fill: "var(--bsb-ink)",
    "font-size": "15",
    "font-weight": "700",
    opacity: "0.22",
  });
  const textEl = createSvgEl("text", {
    x: "106",
    y: "45",
    "text-anchor": "middle",
    fill: "#ffffff",
    "font-size": "15",
    "font-weight": "700",
    "letter-spacing": "0.04em",
  });
  textEl.textContent = options.label;
  textShadow.textContent = options.label;

  capGroup.append(sideBody, topFace, highlightArc, textShadow, textEl);
  svg.append(plateShadow, plateBase, capGroup);

  const renderPress = (pressRatio: number) => {
    const dy = clamp(pressRatio, -0.25, 1.1) * 14;
    const topY = 41 + dy;
    sideBody.setAttribute(
      "d",
      `M 40 ${topY.toFixed(1)} L 40 67 A 66 22 0 0 0 172 67 L 172 ${topY.toFixed(1)} Z`,
    );
    topFace.setAttribute("cy", topY.toFixed(1));
    highlightArc.setAttribute("transform", `translate(0, ${dy.toFixed(1)})`);
    textEl.setAttribute("y", (topY + 5).toFixed(1));
    textShadow.setAttribute("y", (topY + 6.5).toFixed(1));
  };

  const spring = new SpringAnimator(0, { stiffness: 360, damping: 16 }, (v) => {
    renderPress(v);
  });

  renderPress(0);

  let busy = false;
  let resetTimer: number | null = null;

  btn.addEventListener("pointerdown", () => {
    if (!busy) spring.setTarget(0.95);
  });
  btn.addEventListener("pointerup", () => {
    if (!busy) spring.setTarget(0, -3.5);
  });
  btn.addEventListener("pointerleave", () => {
    if (!busy) spring.setTarget(0);
  });
  btn.addEventListener("pointercancel", () => {
    if (!busy) spring.setTarget(0);
  });

  btn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    btn.disabled = true;
    spring.setTarget(0.9, 1.5);
    try {
      await options.onPress();
      const savedText = options.savedLabel ?? "已盖章 ✓";
      textEl.textContent = savedText;
      textShadow.textContent = savedText;
      topFace.setAttribute("fill", "var(--bsb-mint)");
      sideBody.setAttribute("fill", "var(--bsb-mint-deep)");
      textEl.setAttribute("fill", "#1f1b17");
      textShadow.setAttribute("opacity", "0.08");
      spring.setTarget(0, -4.5);
      if (resetTimer !== null) window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        resetTimer = null;
        textEl.textContent = options.label;
        textShadow.textContent = options.label;
        topFace.setAttribute("fill", "var(--bsb-peach)");
        sideBody.setAttribute("fill", "var(--bsb-peach-deep)");
        textEl.setAttribute("fill", "#ffffff");
        textShadow.setAttribute("opacity", "0.22");
      }, 2200);
    } finally {
      busy = false;
      btn.disabled = false;
    }
  });

  return {
    el: btn,
    destroy() {
      if (resetTimer !== null) window.clearTimeout(resetTimer);
      spring.destroy();
    },
  };
}

/**
 * Declarative mapping from existing slider IDs to tactile widget designs.
 */
export function getGlobalWidgetMeta(slider: SliderDef, fallbackIdx = 1): TactileWidgetMeta {
  switch (slider.id) {
    case "cog-body-energy":
      return {
        code: "01 · DIAL",
        widgetType: "dial",
        accent: "peach",
        tape: "none",
        expressionMode: "energy",
        invertDisplayPercent: true,
      };
    case "cog-bandwidth":
      return {
        code: "02 · GAUGE",
        widgetType: "gauge",
        accent: "mint",
        tape: "mint",
      };
    case "cog-time-window":
      return {
        code: "03 · TUBE",
        widgetType: "capsule",
        accent: "mint",
        tape: "none",
      };
    case "cog-ai-depth":
      return {
        code: "05 · RADIO",
        widgetType: "radio",
        accent: "lavender",
        tape: "lavender",
        spanTwo: true,
        radioStops: [
          { value: -100, label: "别打扰" },
          { value: -50, label: "轻提醒" },
          { value: 0, label: "商量" },
          { value: 50, label: "推进" },
          { value: 100, label: "接管" },
        ],
      };
    case "cog-friction":
      return {
        code: "06 · TOGGLE",
        widgetType: "toggle",
        accent: "peach",
        tape: "none",
        expressionMode: "friction",
      };
    case "cog-goal-clarity":
      return {
        code: "07 · GAUGE",
        widgetType: "gauge",
        accent: "butter",
        tape: "none",
      };
    case "cog-diverge":
      return {
        code: "08 · JELLY",
        widgetType: "jelly",
        accent: "lavender",
        tape: "none",
      };
    case "cog-maint-vs-build":
      return {
        code: "09 · JELLY",
        widgetType: "jelly",
        accent: "butter",
        tape: "none",
      };
    default:
      if (slider.category === "quota") {
        return {
          code: "QUOTA · JELLY",
          widgetType: "jelly",
          accent: "peach",
          tape: "none",
        };
      }
      return {
        code: `${String(fallbackIdx).padStart(2, "0")} · JELLY`,
        widgetType: "jelly",
        accent: "accent",
        tape: "none",
      };
  }
}

export function getTaskWidgetMeta(slider: SliderDef, fallbackIdx = 1): TactileWidgetMeta {
  switch (slider.id) {
    case "task-motivation":
      return {
        code: "T1 · DIAL",
        widgetType: "dial",
        accent: "peach",
        tape: "none",
        expressionMode: "motivation",
      };
    case "task-familiarity":
      return {
        code: "T2 · GAUGE",
        widgetType: "gauge",
        accent: "mint",
        tape: "mint",
      };
    case "task-stuck":
      return {
        code: "T3 · TUBE",
        widgetType: "capsule",
        accent: "peach",
        tape: "none",
      };
    case "task-depth":
      return {
        code: "T4 · TOGGLE",
        widgetType: "toggle",
        accent: "butter",
        tape: "none",
        expressionMode: "depth",
      };
    case "task-agent-role":
      return {
        code: "T5 · RADIO",
        widgetType: "radio",
        accent: "lavender",
        tape: "lavender",
        spanTwo: true,
        radioStops: [
          { value: -100, label: "陪聊" },
          { value: -50, label: "理思路" },
          { value: 0, label: "共推" },
          { value: 50, label: "多代劳" },
          { value: 100, label: "全接管" },
        ],
      };
    case "task-quota-willing":
      return {
        code: "T6 · JELLY",
        widgetType: "jelly",
        accent: "mint",
        tape: "none",
      };
    default:
      return {
        code: `T${fallbackIdx} · JELLY`,
        widgetType: "jelly",
        accent: "accent",
        tape: "none",
      };
  }
}
