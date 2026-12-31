import test from "node:test";
import assert from "node:assert/strict";
import {
  stepSpring,
  wobblyArcPath,
  wobblyCirclePath,
  wobblyRectPath,
} from "./tactile-physics.ts";
import { mergePluginData } from "./defaults.ts";

test("stepSpring converges and settles exactly at target", () => {
  let state = { value: 0, velocity: 0, target: 1 };
  let settled = false;
  for (let i = 0; i < 240; i++) {
    const res = stepSpring(state, 1 / 60, { stiffness: 260, damping: 18, precision: 0.001 });
    state = res.next;
    settled = res.settled;
    if (settled) break;
  }
  assert.equal(settled, true);
  assert.equal(state.value, 1);
  assert.equal(state.velocity, 0);
});

test("stepSpring shows overshoot for underdamped spring and stays stable on large dt", () => {
  let state = { value: 0, velocity: 0, target: 1 };
  let maxVal = 0;
  for (let i = 0; i < 90; i++) {
    const res = stepSpring(state, 1 / 60, { stiffness: 260, damping: 12 });
    state = res.next;
    if (state.value > maxVal) maxVal = state.value;
  }
  assert.ok(maxVal > 1.02, `expected overshoot > 1.02, got ${maxVal}`);

  // Large dt spike must be clamped and stay finite
  const spiked = stepSpring({ value: 0, velocity: 0, target: 1 }, 5.0, { stiffness: 260, damping: 18 });
  assert.ok(Number.isFinite(spiked.next.value));
  assert.ok(Number.isFinite(spiked.next.velocity));
});

test("hand-drawn SVG path generators are deterministic and respond to boil frame seeds", () => {
  const r1 = wobblyRectPath(10, 10, 100, 40, 12, 42, 0.8);
  const r2 = wobblyRectPath(10, 10, 100, 40, 12, 42, 0.8);
  const r3 = wobblyRectPath(10, 10, 100, 40, 12, 55, 0.8);
  assert.equal(r1, r2);
  assert.notEqual(r1, r3);
  assert.ok(r1.startsWith("M ") && r1.endsWith("Z"));

  const c1 = wobblyCirclePath(50, 50, 20, 7, 0.6);
  const c2 = wobblyCirclePath(50, 50, 20, 7, 0.6);
  const c3 = wobblyCirclePath(50, 50, 20, 19, 0.6);
  assert.equal(c1, c2);
  assert.notEqual(c1, c3);

  const a1 = wobblyArcPath(100, 90, 70, 180, 360, 13, 0.5);
  const a2 = wobblyArcPath(100, 90, 70, 180, 360, 13, 0.5);
  const a3 = wobblyArcPath(100, 90, 70, 180, 360, 27, 0.5);
  assert.equal(a1, a2);
  assert.notEqual(a1, a3);
});

test("mergePluginData defaults and validates themeMode safely", () => {
  const def = mergePluginData(null);
  assert.equal(def.settings.themeMode, "obsidian");

  const sketch = mergePluginData({
    settings: { ...def.settings, themeMode: "sketchbook" },
  });
  assert.equal(sketch.settings.themeMode, "sketchbook");

  const invalid = mergePluginData({
    settings: {
      ...def.settings,
      themeMode: "invalid-mode" as unknown as "obsidian",
    },
  });
  assert.equal(invalid.settings.themeMode, "obsidian");
});
