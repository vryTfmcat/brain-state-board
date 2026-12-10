import test from "node:test";
import assert from "node:assert/strict";
import {
  compileStateDb,
  evaluateQuotaTotal,
  evaluateSlider,
  formatSliderSnapshotJsonl,
  formatSliderSnapshotMarkdown,
  parseDiaryMarkdown,
  parseTodoMarkdown,
  renderStateMarkdown,
  renderTaskSnapshotMarkdown,
} from "./state-compiler.ts";
import {
  createDefaultPluginData,
  createTaskPanelFromSortingCard,
  getTaskSliderPresetsForZone,
  mergePluginData,
} from "./defaults.ts";

test("mergePluginData preserves custom/deleted quota sliders while adding new cognitive sliders", () => {
  const migrated = mergePluginData({
    settings: {
      sliderRecordDir: "40_个人资料/记录/脑状态记录",
      stateDir: "80_Codex工作区/个人状态库",
      diaryFolder: "40_个人资料/日记/每日",
      diaryDays: 3,
      todoFolder: "00_Inbox/待办",
      maxTodos: 20,
      recentExpiredDays: 7,
      includeAgentSurplusPool: true,
    },
    sliders: [
      {
        id: "quota-gemini",
        name: "Agent 额度焦虑",
        category: "quota",
        kind: "bipolar",
        target: "Gemini",
        leftLabel: "怕不够用",
        centerLabel: "无焦虑",
        rightLabel: "怕过期用不完",
        value: 50,
        note: "test",
        ttlHours: 48,
        updatedAt: "2026-12-09T14:00:00+08:00",
      },
      {
        id: "cog-bandwidth",
        name: "脑内带宽 / 负荷",
        category: "cognitive",
        kind: "bipolar",
        leftLabel: "空白发呆 / 欠刺激",
        centerLabel: "清晰流畅",
        rightLabel: "过载噪音 / 快撑爆",
        value: 30,
        note: "",
        ttlHours: 4,
        updatedAt: "2026-12-09T14:00:00+08:00",
      },
    ],
  });

  assert.equal(migrated.settings.sliderRecordDir, "40_个人资料/人机协作工具箱/脑状态记录");
  // Should NOT re-add deleted quota-claude
  assert.equal(migrated.sliders.some((s) => s.id === "quota-claude"), false);
  // Should preserve existing value & group
  const bw = migrated.sliders.find((s) => s.id === "cog-bandwidth");
  assert.equal(bw?.value, 30);
  assert.equal(bw?.group, "body_time");
  // Should append all new built-in cognitive sliders
  assert.ok(migrated.sliders.some((s) => s.id === "cog-body-energy"));
  assert.ok(migrated.sliders.some((s) => s.id === "cog-time-window"));
  assert.ok(migrated.sliders.some((s) => s.id === "cog-goal-clarity"));
  assert.ok(migrated.sliders.some((s) => s.id === "cog-maint-vs-build"));
  assert.ok(migrated.taskPanels.length >= 1);
});

test("evaluateSlider and evaluateQuotaTotal work for auto and manual modes", () => {
  const nowMs = new Date("2026-12-09T14:00:00+08:00").getTime();
  const data = createDefaultPluginData();
  const quotas = data.sliders.filter((s) => s.category === "quota");

  assert.equal(evaluateSlider(quotas[0], nowMs, 7).status, "unset");

  quotas[0].value = 80;
  quotas[0].updatedAt = "2026-12-09T13:00:00+08:00";
  quotas[1].value = 45;
  quotas[1].updatedAt = "2026-12-09T13:30:00+08:00";

  const twoAuto = evaluateQuotaTotal(quotas, data.quotaGroup.totalSlider, false, nowMs, 7);
  assert.equal(twoAuto.mode, "auto");
  assert.equal(twoAuto.activeAgentCount, 2);
  assert.equal(twoAuto.evaluated.value, 65);

  data.quotaGroup.totalSlider.value = -35;
  data.quotaGroup.totalSlider.updatedAt = "2026-12-09T13:45:00+08:00";
  const manual = evaluateQuotaTotal(quotas, data.quotaGroup.totalSlider, true, nowMs, 7);
  assert.equal(manual.mode, "manual");
  assert.equal(manual.evaluated.value, -35);
});

test("parseDiaryMarkdown and parseTodoMarkdown parse expected entries", () => {
  const parsed = parseDiaryMarkdown({
    date: "2026-12-09",
    path: "40_个人资料/日记/每日/2026/2026-12/2026-12-09.md",
    mtime: "2026-12-09T13:10:00+08:00",
    content: "---\ndate: \"2026-12-09\"\n---\n12:22 取快递\n<!-- mi-fitness-sleep:start -->\n> - 总睡眠：8小时\n<!-- mi-fitness-sleep:end -->",
  });
  assert.deepEqual(parsed.sleepSummary, ["总睡眠：8小时"]);
  assert.deepEqual(parsed.lines, ["12:22 取快递"]);

  assert.equal(
    parseTodoMarkdown({
      folder: "Agent余量任务",
      path: "00_Inbox/待办/任务存储器/Agent余量任务/_任务池.md",
      mtime: "2026-12-09T12:00:00+08:00",
      content: "# 池子",
    }),
    null,
  );
});

test("renderTaskSnapshotMarkdown formats task sliders with and without global context", () => {
  const data = createDefaultPluginData();
  const now = new Date("2026-12-09T14:30:00+08:00");

  // Activate one global cognitive slider and one quota slider
  const bw = data.sliders.find((s) => s.id === "cog-bandwidth")!;
  bw.value = 50;
  bw.updatedAt = "2026-12-09T14:00:00+08:00";

  const claude = data.sliders.find((s) => s.id === "quota-claude")!;
  claude.value = 70;
  claude.updatedAt = "2026-12-09T14:00:00+08:00";

  const task = data.taskPanels[0];
  task.title = "重构滑块组件";
  task.background = "原生 range 在 Obsidian 里宽度太窄";
  task.expectedOutput = "全宽像素对齐滑块";
  task.sliders[0].value = 60;
  task.sliders[0].updatedAt = "2026-12-09T14:25:00+08:00";

  task.includeGlobalContext = true;
  const withGlobal = renderTaskSnapshotMarkdown(task, data, now);
  assert.match(withGlobal, /当前任务状态快照：重构滑块组件/);
  assert.match(withGlobal, /原生 range 在 Obsidian 里宽度太窄/);
  assert.match(withGlobal, /推进意愿 \/ 启动感/);
  assert.match(withGlobal, /附：当前全局状态/);
  assert.match(withGlobal, /总 Agent 额度焦虑/);

  task.includeGlobalContext = false;
  const withoutGlobal = renderTaskSnapshotMarkdown(task, data, now);
  assert.doesNotMatch(withoutGlobal, /附：当前全局状态/);
});

test("compileStateDb and slider snapshot formatters work without scratchpad", () => {
  const data = createDefaultPluginData();
  data.sliders.find((s) => s.id === "quota-claude")!.value = 75;
  data.sliders.find((s) => s.id === "quota-claude")!.updatedAt = "2026-12-09T13:30:00+08:00";

  const now = new Date("2026-12-09T14:00:00+08:00");
  const db = compileStateDb(data, [], [], now);
  const md = renderStateMarkdown(db);
  assert.match(md, /总 Agent 额度焦虑/);
  assert.doesNotMatch(md, /草稿纸/);

  const snapMd = formatSliderSnapshotMarkdown(data, now);
  assert.match(snapMd, /^## 2026-12-09 14:00:00/m);
  const snapJsonl = JSON.parse(formatSliderSnapshotJsonl(data, now));
  assert.equal(snapJsonl.quotaSummary.value, 75);
});

test("getTaskSliderPresetsForZone and createTaskPanelFromSortingCard apply zone presets", () => {
  const hardPresets = getTaskSliderPresetsForZone({ id: "zone-hard-start", title: "🔥 想做 · 但启动复杂/觉得难" });
  assert.equal(hardPresets["task-stuck"], 65);
  assert.equal(hardPresets["task-familiarity"], -35);

  const blurPresets = getTaskSliderPresetsForZone({ id: "zone-curious-blur", title: "🌱 有兴趣很轻松 · 但暂时没思路" });
  assert.equal(blurPresets["task-agent-role"], -50);

  const customWaitPresets = getTaskSliderPresetsForZone({ id: "zone-custom-1", title: "正在做但是需要等待进度" });
  assert.equal(customWaitPresets["task-familiarity"], 40);

  const unsortedPresets = getTaskSliderPresetsForZone(null);
  assert.deepEqual(unsortedPresets, {});

  const panel = createTaskPanelFromSortingCard(
    {
      id: "c1",
      kind: "todo",
      title: "AI协作与认知框架研究",
      note: "启动太复杂",
      zoneId: "zone-hard-start",
    },
    { id: "zone-hard-start", title: "🔥 想做 · 但启动复杂/觉得难" },
    "2026-12-09T15:15:00+08:00",
  );
  assert.equal(panel.title, "AI协作与认知框架研究");
  assert.match(panel.background, /来自「🔥 想做 · 但启动复杂\/觉得难」 · 启动太复杂/);
  assert.equal(panel.sliders.find((s) => s.id === "task-stuck")?.value, 65);
  assert.equal(panel.sliders.find((s) => s.id === "task-stuck")?.updatedAt, "2026-12-09T15:15:00+08:00");
});

test("fresh setup shares its output folder and existing installations keep their paths", () => {
  const fresh = mergePluginData(null).settings;
  assert.equal(fresh.stateDir, "脑脑仪表盘");
  assert.equal(fresh.sliderRecordDir, fresh.stateDir);
  assert.equal(fresh.storageConfigured, false);
  assert.equal(mergePluginData({ settings: fresh }).settings.storageConfigured, false);

  const existing = mergePluginData({
    settings: { ...fresh, storageConfigured: undefined, stateDir: "状态", sliderRecordDir: "日志" },
  }).settings;
  assert.equal(existing.storageConfigured, true);
  assert.equal(existing.stateDir, "状态");
  assert.equal(existing.sliderRecordDir, "日志");
});
