export type SliderCategory = "quota" | "cognitive" | "custom";
export type CognitiveGroup = "body_time" | "intent_collab";
export type SliderKind = "bipolar" | "unipolar";
export type SliderStatus = "active" | "recent_expired" | "expired" | "unset";
export type BoardThemeMode = "obsidian" | "sketchbook";

export interface SliderDef {
  id: string;
  name: string;
  category: SliderCategory;
  group?: CognitiveGroup;
  kind: SliderKind;
  target?: string;
  leftLabel: string;
  centerLabel?: string;
  rightLabel: string;
  value: number | null;
  note: string;
  ttlHours: number;
  updatedAt: string | null;
}

export interface QuotaGroupState {
  collapsed: boolean;
  manualOverride: boolean;
  totalSlider: SliderDef;
}

export interface SliderHistoryEntry {
  sliderId: string;
  name: string;
  target?: string;
  value: number;
  note?: string;
  at: string;
}

export interface TaskStatePanel {
  id: string;
  title: string;
  background: string;
  expectedOutput: string;
  includeGlobalContext: boolean;
  sliders: SliderDef[];
  updatedAt: string;
}

export interface PluginSettings {
  sliderRecordDir: string;
  stateDir: string;
  storageConfigured?: boolean;
  diaryFolder: string;
  diaryDays: number;
  todoFolder: string;
  maxTodos: number;
  recentExpiredDays: number;
  includeAgentSurplusPool: boolean;
  themeMode?: BoardThemeMode;
}

export interface PluginData {
  settings: PluginSettings;
  activeTab: "global" | "task";
  activeTaskId: string | null;
  quotaGroup: QuotaGroupState;
  sliders: SliderDef[];
  taskPanels: TaskStatePanel[];
  history: SliderHistoryEntry[];
}

export interface RawDiaryInput {
  date: string;
  path: string;
  mtime: string;
  content: string;
}

export interface RawTodoInput {
  folder: string;
  path: string;
  mtime: string;
  content: string;
}

export interface EvaluatedSlider {
  id: string;
  name: string;
  category: SliderCategory;
  group?: CognitiveGroup;
  kind: SliderKind;
  target?: string;
  value: number | null;
  positionSummary: string;
  note: string;
  status: SliderStatus;
  ttlHours: number;
  updatedAt: string | null;
  expiresAt: string | null;
  remainingMinutes: number | null;
}

export interface QuotaSummaryResult {
  mode: "auto" | "manual";
  activeAgentCount: number;
  evaluated: EvaluatedSlider;
}

export interface ParsedDiarySummary {
  date: string;
  path: string;
  mtime: string;
  sleepSummary: string[];
  lines: string[];
}

export interface ParsedTodoSummary {
  folder: string;
  title: string;
  path: string;
  mtime: string;
  summary: string;
  openItems: string[];
}

export interface ImportedSortingZone {
  id: string;
  title: string;
  subtitle?: string;
}

export interface ImportedSortingCard {
  id: string;
  kind: string;
  title: string;
  note?: string;
  agentLabel?: string;
  refPath?: string;
  zoneId: string | null;
}

export interface PersonalStateDb {
  schemaVersion: number;
  updatedAt: string;
  summaryCounts: {
    activeSliders: number;
    recentExpiredSliders: number;
    diaries: number;
    todos: number;
  };
  quotaSummary: QuotaSummaryResult;
  activeSliders: EvaluatedSlider[];
  recentExpiredSliders: EvaluatedSlider[];
  recentDiaries: ParsedDiarySummary[];
  recentTodos: ParsedTodoSummary[];
}
