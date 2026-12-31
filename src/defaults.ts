import type {
  CognitiveGroup,
  ImportedSortingCard,
  ImportedSortingZone,
  PluginData,
  PluginSettings,
  QuotaGroupState,
  SliderDef,
  TaskStatePanel,
} from "./types.ts";

export const DEFAULT_SETTINGS: PluginSettings = {
  sliderRecordDir: "脑脑仪表盘",
  stateDir: "脑脑仪表盘",
  storageConfigured: false,
  diaryFolder: "",
  diaryDays: 3,
  todoFolder: "",
  maxTodos: 20,
  recentExpiredDays: 7,
  includeAgentSurplusPool: true,
  themeMode: "obsidian",
};

export function createDefaultTotalQuotaSlider(): SliderDef {
  return {
    id: "quota-total",
    name: "总 Agent 额度焦虑",
    category: "quota",
    kind: "bipolar",
    leftLabel: "怕不够用",
    centerLabel: "无焦虑",
    rightLabel: "怕过期用不完",
    value: null,
    note: "",
    ttlHours: 48,
    updatedAt: null,
  };
}

export function createDefaultQuotaGroup(): QuotaGroupState {
  return {
    collapsed: false,
    manualOverride: false,
    totalSlider: createDefaultTotalQuotaSlider(),
  };
}

export function createBuiltInCognitiveSliders(): SliderDef[] {
  return [
    {
      id: "cog-bandwidth",
      name: "脑内带宽 / 负荷",
      category: "cognitive",
      group: "body_time",
      kind: "bipolar",
      leftLabel: "空白发呆 / 欠刺激",
      centerLabel: "清晰流畅",
      rightLabel: "过载噪音 / 快撑爆",
      value: null,
      note: "",
      ttlHours: 4,
      updatedAt: null,
    },
    {
      id: "cog-body-energy",
      name: "身体电量 / 物理疲劳度",
      category: "cognitive",
      group: "body_time",
      kind: "bipolar",
      leftLabel: "刚睡醒 / 电量足",
      centerLabel: "还行",
      rightLabel: "眼累 / 生理低谷",
      value: null,
      note: "",
      ttlHours: 4,
      updatedAt: null,
    },
    {
      id: "cog-time-window",
      name: "离开电脑 / 切线倒计时",
      category: "cognitive",
      group: "body_time",
      kind: "unipolar",
      leftLabel: "随时待在电脑前",
      rightLabel: "再过 1 小时要出门 / 断网",
      value: null,
      note: "",
      ttlHours: 2,
      updatedAt: null,
    },
    {
      id: "cog-goal-clarity",
      name: "对当前主线的确定感",
      category: "cognitive",
      group: "intent_collab",
      kind: "unipolar",
      leftLabel: "清楚下一步怎么走",
      rightLabel: "有点迷糊 / 需要帮我梳理方向",
      value: null,
      note: "",
      ttlHours: 6,
      updatedAt: null,
    },
    {
      id: "cog-maint-vs-build",
      name: "维护型 vs 新建型",
      category: "cognitive",
      group: "intent_collab",
      kind: "bipolar",
      leftLabel: "只想修补 / 整理 / 收尾旧账",
      centerLabel: "平衡",
      rightLabel: "想开新坑 / 探索新点子",
      value: null,
      note: "",
      ttlHours: 6,
      updatedAt: null,
    },
    {
      id: "cog-ai-depth",
      name: "期待 AI 介入深度",
      category: "cognitive",
      group: "intent_collab",
      kind: "bipolar",
      leftLabel: "别打扰 / 只帮我存着",
      centerLabel: "正常商量",
      rightLabel: "直接接管 / 推着走",
      value: null,
      note: "",
      ttlHours: 6,
      updatedAt: null,
    },
    {
      id: "cog-diverge",
      name: "思维发散 vs 收敛",
      category: "cognitive",
      group: "intent_collab",
      kind: "bipolar",
      leftLabel: "在乱逛发散找灵感",
      centerLabel: "平衡",
      rightLabel: "只盯唯一目标收口",
      value: null,
      note: "",
      ttlHours: 6,
      updatedAt: null,
    },
    {
      id: "cog-friction",
      name: "执行阻力",
      category: "cognitive",
      group: "intent_collab",
      kind: "unipolar",
      leftLabel: "顺手就能动",
      rightLabel: "卡住 / 很抗拒启动",
      value: null,
      note: "",
      ttlHours: 6,
      updatedAt: null,
    },
  ];
}

export function createDefaultSliders(): SliderDef[] {
  return [
    ...createBuiltInCognitiveSliders(),
    {
      id: "quota-claude",
      name: "Agent 额度焦虑",
      category: "quota",
      kind: "bipolar",
      target: "Claude",
      leftLabel: "怕不够用",
      centerLabel: "无焦虑",
      rightLabel: "怕过期用不完",
      value: null,
      note: "",
      ttlHours: 48,
      updatedAt: null,
    },
    {
      id: "quota-gemini",
      name: "Agent 额度焦虑",
      category: "quota",
      kind: "bipolar",
      target: "Gemini",
      leftLabel: "怕不够用",
      centerLabel: "无焦虑",
      rightLabel: "怕过期用不完",
      value: null,
      note: "",
      ttlHours: 48,
      updatedAt: null,
    },
    {
      id: "quota-codex",
      name: "Agent 额度焦虑",
      category: "quota",
      kind: "bipolar",
      target: "Codex",
      leftLabel: "怕不够用",
      centerLabel: "无焦虑",
      rightLabel: "怕过期用不完",
      value: null,
      note: "",
      ttlHours: 48,
      updatedAt: null,
    },
  ];
}

export function createTaskPanel(title: string, id = `task-${Date.now().toString(36)}`): TaskStatePanel {
  const nowIso = new Date().toISOString();
  return {
    id,
    title: title.trim() || "当前临时任务",
    background: "",
    expectedOutput: "",
    includeGlobalContext: true,
    updatedAt: nowIso,
    sliders: [
      {
        id: "task-motivation",
        name: "推进意愿 / 启动感",
        category: "custom",
        kind: "bipolar",
        leftLabel: "硬着头皮逼自己做",
        centerLabel: "平常心",
        rightLabel: "很有兴致想深入",
        value: null,
        note: "",
        ttlHours: 24,
        updatedAt: null,
      },
      {
        id: "task-familiarity",
        name: "熟悉与把握度",
        category: "custom",
        kind: "bipolar",
        leftLabel: "完全摸不着头脑",
        centerLabel: "大概有数",
        rightLabel: "很熟只是嫌麻烦",
        value: null,
        note: "",
        ttlHours: 24,
        updatedAt: null,
      },
      {
        id: "task-stuck",
        name: "卡住 / 混乱程度",
        category: "custom",
        kind: "unipolar",
        leftLabel: "思路顺畅",
        rightLabel: "卡死 / 脑子一团乱",
        value: null,
        note: "",
        ttlHours: 24,
        updatedAt: null,
      },
      {
        id: "task-depth",
        name: "本次投入意愿",
        category: "custom",
        kind: "bipolar",
        leftLabel: "随便凑合先跑通",
        centerLabel: "正常质量",
        rightLabel: "想认真打磨做好",
        value: null,
        note: "",
        ttlHours: 24,
        updatedAt: null,
      },
      {
        id: "task-agent-role",
        name: "希望 Agent 的角色",
        category: "custom",
        kind: "bipolar",
        leftLabel: "只当陪聊 / 帮理思路",
        centerLabel: "一起讨论推进",
        rightLabel: "尽量全权代劳执行",
        value: null,
        note: "",
        ttlHours: 24,
        updatedAt: null,
      },
      {
        id: "task-quota-willing",
        name: "额度消耗心理预期",
        category: "custom",
        kind: "bipolar",
        leftLabel: "小改动省着点用",
        centerLabel: "正常消耗",
        rightLabel: "舍得花额度深入做",
        value: null,
        note: "",
        ttlHours: 24,
        updatedAt: null,
      },
    ],
  };
}

export function getTaskSliderPresetsForZone(
  zone: ImportedSortingZone | null,
): Record<string, number> {
  if (!zone) return {};
  const id = zone.id;
  const title = zone.title;

  if (id === "zone-hard-start" || /复杂|困难|难|启动/.test(title)) {
    return {
      "task-motivation": 45,
      "task-familiarity": -35,
      "task-stuck": 65,
      "task-depth": 30,
      "task-agent-role": 30,
      "task-quota-willing": 20,
    };
  }
  if (id === "zone-curious-blur" || /兴趣|轻松|没思路|不知道怎么/.test(title)) {
    return {
      "task-motivation": 50,
      "task-familiarity": -45,
      "task-stuck": 40,
      "task-depth": 0,
      "task-agent-role": -50,
      "task-quota-willing": 0,
    };
  }
  if (id === "zone-easy-go" || /顺手|推进|低阻力|马上/.test(title)) {
    return {
      "task-motivation": 40,
      "task-familiarity": 45,
      "task-stuck": 15,
      "task-depth": 0,
      "task-agent-role": 15,
      "task-quota-willing": -20,
    };
  }
  if (id === "zone-agent-fit" || /Agent|agent|额度|代劳|自动/.test(title)) {
    return {
      "task-motivation": 0,
      "task-familiarity": 25,
      "task-stuck": 20,
      "task-depth": 25,
      "task-agent-role": 80,
      "task-quota-willing": 75,
    };
  }
  if (id === "zone-parked" || /放放|不想碰|暂缓|搁置/.test(title)) {
    return {
      "task-motivation": -55,
      "task-stuck": 35,
      "task-depth": -40,
      "task-agent-role": -30,
      "task-quota-willing": -40,
    };
  }
  if (/等待|进度|审核/.test(title)) {
    return {
      "task-motivation": 10,
      "task-familiarity": 40,
      "task-stuck": 20,
      "task-depth": -20,
      "task-agent-role": -20,
      "task-quota-willing": -30,
    };
  }
  return {};
}

export function createTaskPanelFromSortingCard(
  card: ImportedSortingCard,
  zone: ImportedSortingZone | null,
  nowIso: string,
): TaskStatePanel {
  const panel = createTaskPanel(card.title);
  const sourceLabel = zone ? zone.title : "思绪浅滩";
  const notePart = card.note?.trim() ? ` · ${card.note.trim()}` : "";
  const agentPart = card.agentLabel ? `（${card.agentLabel}对话）` : "";
  panel.background = `来自「${sourceLabel}」${agentPart}${notePart}`;
  panel.updatedAt = nowIso;

  const presets = getTaskSliderPresetsForZone(zone);
  for (const s of panel.sliders) {
    if (Object.prototype.hasOwnProperty.call(presets, s.id)) {
      s.value = presets[s.id];
      s.updatedAt = nowIso;
    }
  }
  return panel;
}

export function createDefaultPluginData(): PluginData {
  const starterTask = createTaskPanel("当前临时任务", "task-default");
  return {
    settings: { ...DEFAULT_SETTINGS },
    activeTab: "global",
    activeTaskId: starterTask.id,
    quotaGroup: createDefaultQuotaGroup(),
    sliders: createDefaultSliders(),
    taskPanels: [starterTask],
    history: [],
  };
}

const COGNITIVE_GROUP_MAP: Record<string, CognitiveGroup> = {
  "cog-bandwidth": "body_time",
  "cog-body-energy": "body_time",
  "cog-time-window": "body_time",
  "cog-goal-clarity": "intent_collab",
  "cog-maint-vs-build": "intent_collab",
  "cog-ai-depth": "intent_collab",
  "cog-diverge": "intent_collab",
  "cog-friction": "intent_collab",
};

function normalizeSliderDef(s: SliderDef, fallbackTtl = 24): SliderDef {
  const group = s.group ?? COGNITIVE_GROUP_MAP[s.id];
  return {
    ...s,
    ...(group ? { group } : {}),
    note: typeof s.note === "string" ? s.note : "",
    ttlHours: typeof s.ttlHours === "number" && s.ttlHours > 0 ? s.ttlHours : fallbackTtl,
    updatedAt: typeof s.updatedAt === "string" ? s.updatedAt : null,
    value: typeof s.value === "number" ? s.value : null,
  };
}

export function mergePluginData(raw: Partial<PluginData> | null | undefined): PluginData {
  const defaults = createDefaultPluginData();
  if (!raw || typeof raw !== "object") {
    return defaults;
  }

  const rawSettings = (raw.settings ?? {}) as Partial<PluginSettings>;
  const rawSliderDir = rawSettings.sliderRecordDir;
  const settings: PluginSettings = {
    sliderRecordDir:
      rawSliderDir === "40_个人资料/记录/脑状态记录"
        ? "40_个人资料/人机协作工具箱/脑状态记录"
        : rawSliderDir || rawSettings.stateDir || defaults.settings.sliderRecordDir,
    stateDir: rawSettings.stateDir || defaults.settings.stateDir,
    storageConfigured: rawSettings.storageConfigured ?? Boolean(rawSettings.stateDir || rawSliderDir),
    diaryFolder: rawSettings.diaryFolder || defaults.settings.diaryFolder,
    diaryDays: typeof rawSettings.diaryDays === "number" ? rawSettings.diaryDays : defaults.settings.diaryDays,
    todoFolder: rawSettings.todoFolder || defaults.settings.todoFolder,
    maxTodos: typeof rawSettings.maxTodos === "number" ? rawSettings.maxTodos : defaults.settings.maxTodos,
    recentExpiredDays:
      typeof rawSettings.recentExpiredDays === "number"
        ? rawSettings.recentExpiredDays
        : defaults.settings.recentExpiredDays,
    includeAgentSurplusPool:
      typeof rawSettings.includeAgentSurplusPool === "boolean"
        ? rawSettings.includeAgentSurplusPool
        : defaults.settings.includeAgentSurplusPool,
    themeMode: rawSettings.themeMode === "sketchbook" ? "sketchbook" : "obsidian",
  };

  const rawQuota = raw.quotaGroup;
  const quotaGroup: QuotaGroupState =
    rawQuota && typeof rawQuota === "object"
      ? {
          collapsed: Boolean(rawQuota.collapsed),
          manualOverride: Boolean(rawQuota.manualOverride),
          totalSlider:
            rawQuota.totalSlider && typeof rawQuota.totalSlider === "object"
              ? normalizeSliderDef(rawQuota.totalSlider, 48)
              : defaults.quotaGroup.totalSlider,
        }
      : defaults.quotaGroup;

  // Preserve user's existing quota & custom sliders untouched; safely append missing new built-in cognitive sliders
  const rawSliders = Array.isArray(raw.sliders) ? raw.sliders : null;
  let sliders: SliderDef[];
  if (rawSliders && rawSliders.length > 0) {
    sliders = rawSliders.map((s) => normalizeSliderDef(s));
    const existingIds = new Set(sliders.map((s) => s.id));
    for (const builtIn of createBuiltInCognitiveSliders()) {
      if (!existingIds.has(builtIn.id)) {
        sliders.push(builtIn);
      }
    }
  } else {
    sliders = defaults.sliders;
  }

  const rawTaskPanels = Array.isArray(raw.taskPanels) ? raw.taskPanels : null;
  const taskPanels: TaskStatePanel[] =
    rawTaskPanels && rawTaskPanels.length > 0
      ? rawTaskPanels.map((tp) => ({
          id: typeof tp.id === "string" && tp.id ? tp.id : `task-${Date.now().toString(36)}`,
          title: typeof tp.title === "string" && tp.title ? tp.title : "未命名任务",
          background: typeof tp.background === "string" ? tp.background : "",
          expectedOutput: typeof tp.expectedOutput === "string" ? tp.expectedOutput : "",
          includeGlobalContext: typeof tp.includeGlobalContext === "boolean" ? tp.includeGlobalContext : true,
          sliders: Array.isArray(tp.sliders) ? tp.sliders.map((s) => normalizeSliderDef(s, 24)) : createTaskPanel("tmp").sliders,
          updatedAt: typeof tp.updatedAt === "string" ? tp.updatedAt : new Date().toISOString(),
        }))
      : defaults.taskPanels;

  const activeTab = raw.activeTab === "task" ? "task" : "global";
  const activeTaskId =
    typeof raw.activeTaskId === "string" && taskPanels.some((t) => t.id === raw.activeTaskId)
      ? raw.activeTaskId
      : taskPanels[0].id;

  const history = Array.isArray(raw.history) ? raw.history.slice(-200) : [];

  return {
    settings,
    activeTab,
    activeTaskId,
    quotaGroup,
    sliders,
    taskPanels,
    history,
  };
}
