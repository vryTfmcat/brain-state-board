import type { SliderKind } from "./types.ts";

export interface GaugeSliderOptions {
  kind: SliderKind;
  initialValue: number | null;
  step?: number;
  ariaLabel?: string;
  onInput: (value: number) => void;
  onCommit?: (value: number) => void;
}

export interface GaugeSliderHandle {
  el: HTMLElement;
  setValue: (value: number | null) => void;
}

/**
 * Custom full-width pointer-driven gauge slider (never uses native <input type="range">,
 * avoiding Obsidian app.css width constraints and ensuring exact pixel tick alignment).
 */
export function mountGaugeSlider(
  container: HTMLElement,
  options: GaugeSliderOptions,
): GaugeSliderHandle {
  const min = options.kind === "bipolar" ? -100 : 0;
  const max = 100;
  const step = options.step ?? 5;
  let currentValue: number | null = options.initialValue;

  const root = container.createDiv({
    cls: "bsb-gauge",
    attr: {
      role: "slider",
      tabindex: "0",
      "aria-label": options.ariaLabel ?? "状态滑块",
      "aria-valuemin": String(min),
      "aria-valuemax": String(max),
    },
  });

  const inner = root.createDiv({ cls: "bsb-gauge-inner" });
  inner.createDiv({ cls: "bsb-gauge-rail" });
  const fillEl = inner.createDiv({ cls: "bsb-gauge-fill" });

  const ticksEl = inner.createDiv({ cls: "bsb-gauge-ticks" });
  const tickPcts = options.kind === "bipolar" ? [0, 25, 50, 75, 100] : [0, 50, 100];
  for (const pct of tickPcts) {
    const t = ticksEl.createSpan({
      cls: options.kind === "bipolar" && pct === 50 ? "bsb-gauge-tick is-center" : "bsb-gauge-tick",
    });
    t.style.left = `${pct}%`;
  }

  const thumbEl = inner.createDiv({ cls: "bsb-gauge-thumb" });

  const valueToPercent = (v: number): number => {
    const clamped = Math.max(min, Math.min(max, v));
    return ((clamped - min) / (max - min)) * 100;
  };

  const renderVisual = () => {
    const isUnset = currentValue === null;
    root.toggleClass("is-unset", isUnset);
    const displayVal = currentValue ?? 0;
    const pct = valueToPercent(displayVal);

    thumbEl.style.left = `${pct}%`;
    root.setAttribute("aria-valuenow", isUnset ? "" : String(displayVal));

    if (isUnset) {
      fillEl.style.width = "0%";
      fillEl.style.left = "0%";
      return;
    }

    if (options.kind === "bipolar") {
      if (displayVal >= 0) {
        fillEl.style.left = "50%";
        fillEl.style.width = `${Math.max(0, pct - 50)}%`;
      } else {
        fillEl.style.left = `${pct}%`;
        fillEl.style.width = `${Math.max(0, 50 - pct)}%`;
      }
    } else {
      fillEl.style.left = "0%";
      fillEl.style.width = `${pct}%`;
    }
  };

  const snapValueFromClientX = (clientX: number): number => {
    const rect = inner.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / width));
    const raw = min + ratio * (max - min);
    const snapped = Math.round(raw / step) * step;
    return Math.max(min, Math.min(max, snapped));
  };

  let dragging = false;

  inner.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    inner.setPointerCapture(e.pointerId);
    const next = snapValueFromClientX(e.clientX);
    currentValue = next;
    renderVisual();
    options.onInput(next);
    root.focus();
    e.preventDefault();
  });

  inner.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const next = snapValueFromClientX(e.clientX);
    if (next !== currentValue) {
      currentValue = next;
      renderVisual();
      options.onInput(next);
    }
  });

  const endDrag = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (inner.hasPointerCapture(e.pointerId)) {
      inner.releasePointerCapture(e.pointerId);
    }
    const next = snapValueFromClientX(e.clientX);
    currentValue = next;
    renderVisual();
    options.onCommit?.(next);
  };

  inner.addEventListener("pointerup", endDrag);
  inner.addEventListener("pointercancel", endDrag);

  root.addEventListener("keydown", (e) => {
    const base = currentValue ?? 0;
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
      currentValue = next;
      renderVisual();
      options.onInput(next);
      options.onCommit?.(next);
    }
  });

  renderVisual();

  return {
    el: root,
    setValue(value: number | null) {
      currentValue = value;
      renderVisual();
    },
  };
}
