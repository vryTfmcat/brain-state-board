import {
  FuzzySuggestModal,
  ItemView,
  Notice,
  TFile,
  normalizePath,
  type App,
  type WorkspaceLeaf,
} from "obsidian";
import { createTaskPanel, createTaskPanelFromSortingCard } from "./defaults.ts";
import { createIconSvg, type IconName } from "./icons.ts";
import {
  describeSliderPosition,
  evaluateQuotaTotal,
  evaluateSlider,
  formatLocalIso,
  formatRemainingDuration,
  parseTodoMarkdown,
  renderTaskSnapshotMarkdown,
} from "./state-compiler.ts";
import {
  getGlobalWidgetMeta,
  getTaskWidgetMeta,
  mountPushStampButton,
  mountTactileWidget,
  type PushStampHandle,
  type TactileControlHandle,
  type TactileWidgetMeta,
} from "./tactile-widgets.ts";
import type BrainStatePlugin from "./main.ts";
import type {
  ImportedSortingCard,
  ImportedSortingZone,
  ParsedTodoSummary,
  SliderDef,
  SliderKind,
  TaskStatePanel,
} from "./types.ts";
import { collectRecentTodos } from "./vault-aggregator.ts";

export const BRAIN_STATE_VIEW_TYPE = "brain-state-board-view";
const WORKBENCH_VIEW_TYPE = "wb-task-calendar-md-view";

const TTL_OPTIONS = [2, 4, 6, 12, 24, 48, 72, 168];

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function formatTtlLabel(hours: number): string {
  if (hours >= 24 && hours % 24 === 0) return `${hours / 24}天`;
  return `${hours}小时`;
}

function makeIconBtnContent(btn: HTMLElement, icon: IconName, label: string, iconSize = 13): void {
  btn.empty();
  btn.appendChild(createIconSvg(icon, iconSize));
  if (label) btn.createSpan({ text: label });
}

class TodoTaskPickerModal extends FuzzySuggestModal<ParsedTodoSummary> {
  private items: ParsedTodoSummary[];
  private onChoose: (item: ParsedTodoSummary) => void;

  constructor(app: App, items: ParsedTodoSummary[], onChoose: (item: ParsedTodoSummary) => void) {
    super(app);
    this.items = items;
    this.onChoose = onChoose;
    this.setPlaceholder("选择一个近期活跃待办作为当前任务面板…");
  }

  getItems(): ParsedTodoSummary[] {
    return this.items;
  }

  getItemText(item: ParsedTodoSummary): string {
    return `[${item.folder}] ${item.title}${item.summary ? ` - ${item.summary}` : ""}`;
  }

  onChooseItem(item: ParsedTodoSummary): void {
    this.onChoose(item);
  }
}

interface SortingCardChoice {
  card: ImportedSortingCard;
  zone: ImportedSortingZone | null;
}

class SortingCardPickerModal extends FuzzySuggestModal<SortingCardChoice> {
  private items: SortingCardChoice[];
  private onChoose: (item: SortingCardChoice) => void;

  constructor(app: App, items: SortingCardChoice[], onChoose: (item: SortingCardChoice) => void) {
    super(app);
    this.items = items;
    this.onChoose = onChoose;
    this.setPlaceholder("从「脑草稿 · 杂物分类板」选择卡片（按所在状态区自动预设滑块）…");
  }

  getItems(): SortingCardChoice[] {
    return this.items;
  }

  getItemText(item: SortingCardChoice): string {
    const zoneLabel = item.zone ? item.zone.title : "思绪浅滩";
    const notePart = item.card.note?.trim() ? ` - ${item.card.note.trim()}` : "";
    return `[${zoneLabel}] ${item.card.title}${notePart}`;
  }

  onChooseItem(item: SortingCardChoice): void {
    this.onChoose(item);
  }
}

export class BrainStateView extends ItemView {
  plugin: BrainStatePlugin;

  private statusEl: HTMLElement | null = null;
  private bodyEl: HTMLElement | null = null;
  private themeToggleBtn: HTMLButtonElement | null = null;
  private footerModeTagEl: HTMLElement | null = null;
  private footerDotsEl: HTMLElement | null = null;
  private stampStatusBadgeEl: HTMLElement | null = null;
  private stampCaptionEl: HTMLElement | null = null;
  private lastStampTime: string | null = null;
  private tabButtons = new Map<"global" | "task", HTMLButtonElement>();
  private sliderRowUpdaterMap = new Map<string, () => void>();
  private totalQuotaUpdater: (() => void) | null = null;
  private snapshotPreEl: HTMLElement | null = null;
  private historyTimers = new Map<string, number>();
  private activeWidgetHandles: TactileControlHandle[] = [];
  private activeStampHandle: PushStampHandle | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: BrainStatePlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return BRAIN_STATE_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "脑脑仪表盘";
  }

  getIcon(): string {
    return "sliders-horizontal";
  }

  async onOpen(): Promise<void> {
    this.renderShell();
  }

  async onClose(): Promise<void> {
    this.cleanupWidgets();
    for (const timer of this.historyTimers.values()) {
      window.clearTimeout(timer);
    }
    this.historyTimers.clear();
  }

  private cleanupWidgets(): void {
    for (const handle of this.activeWidgetHandles) {
      handle.destroy();
    }
    this.activeWidgetHandles = [];
    if (this.activeStampHandle) {
      this.activeStampHandle.destroy();
      this.activeStampHandle = null;
    }
    this.stampStatusBadgeEl = null;
    this.stampCaptionEl = null;
    this.footerDotsEl = null;
  }

  public applyThemeMode(): void {
    const mode = this.plugin.data.settings.themeMode === "sketchbook" ? "sketchbook" : "obsidian";
    this.contentEl.dataset.bsbTheme = mode;
    if (this.themeToggleBtn) {
      const label = mode === "sketchbook" ? "暖纸手绘" : "跟随主题";
      makeIconBtnContent(this.themeToggleBtn, "palette", label, 13);
      this.themeToggleBtn.setAttribute(
        "title",
        mode === "sketchbook"
          ? "当前为 Peach Soda 手绘暖纸皮肤，点击切换回跟随 Obsidian 主题"
          : "当前跟随 Obsidian 浅/深色主题，点击切换为 Peach Soda 手绘暖纸皮肤",
      );
      this.themeToggleBtn.toggleClass("is-accent-pill", mode === "sketchbook");
    }
    if (this.footerModeTagEl) {
      this.footerModeTagEl.setText(mode === "sketchbook" ? "PEACH SODA EDITION" : "OBSIDIAN THEME");
    }
  }

  public switchTab(tab: "global" | "task"): void {
    this.plugin.data.activeTab = tab;
    void this.plugin.saveDataOnly();
    for (const [id, btn] of this.tabButtons) {
      btn.toggleClass("is-active", id === tab);
    }
    this.renderActiveTabBody();
  }

  public refreshStatusSummary(): void {
    if (!this.statusEl) return;
    const summary = this.plugin.lastSyncSummary;
    if (!summary) {
      this.statusEl.setText("未同步");
      this.statusEl.setAttribute("title", "尚未同步状态库，点击立即同步");
      return;
    }
    this.statusEl.setText(`${summary.timeText} · ${summary.activeSliders} 项`);
    this.statusEl.setAttribute(
      "title",
      `已同步 ${summary.timeText} · 有效滑块 ${summary.activeSliders} · 日记 ${summary.diaries} 天 · 待办 ${summary.todos} 条（点击刷新）`,
    );
  }

  public refreshSliderBadges(): void {
    for (const updater of this.sliderRowUpdaterMap.values()) {
      updater();
    }
    this.totalQuotaUpdater?.();
    this.refreshStatusSummary();
    this.refreshFooterDots();
    this.refreshTaskSnapshotPreview();
  }

  private refreshFooterDots(): void {
    if (!this.footerDotsEl) return;
    this.footerDotsEl.empty();
    const nowMs = Date.now();
    const cogSliders = this.plugin.data.sliders.filter((s) => s.category === "cognitive");
    for (const s of cogSliders) {
      const ev = evaluateSlider(s, nowMs, this.plugin.data.settings.recentExpiredDays);
      const dot = this.footerDotsEl.createSpan({ cls: "bsb-footer-dot" });
      dot.toggleClass("is-active", ev.status === "active");
      dot.toggleClass("is-expired", ev.status === "recent_expired" || ev.status === "expired");
      dot.setAttribute("title", `${s.name}：${ev.positionSummary}`);
    }
  }

  public refreshTaskSnapshotPreview(): void {
    if (!this.snapshotPreEl || this.plugin.data.activeTab !== "task") return;
    const task = this.getActiveTaskPanel();
    if (!task) return;
    this.snapshotPreEl.textContent = renderTaskSnapshotMarkdown(task, this.plugin.data, new Date());
  }

  private getActiveTaskPanel(): TaskStatePanel | null {
    const panels = this.plugin.data.taskPanels;
    if (panels.length === 0) return null;
    const found = panels.find((t) => t.id === this.plugin.data.activeTaskId);
    return found ?? panels[0];
  }

  private async jumpToWorkbenchOps(): Promise<void> {
    const workspace = this.app.workspace;
    const existing = workspace.getLeavesOfType(WORKBENCH_VIEW_TYPE);
    const leaf = existing[0] ?? workspace.getLeaf("tab");
    try {
      if (leaf.getViewState().type !== WORKBENCH_VIEW_TYPE) {
        await leaf.setViewState({ type: WORKBENCH_VIEW_TYPE, active: true });
      }
      const view = leaf.view as { setLens?: (lens: string) => void } | undefined;
      if (typeof view?.setLens === "function") {
        view.setLens("ops");
        workspace.revealLeaf(leaf);
        return;
      }
      new Notice("未能切换到镜头2：请确认「AI 任务规划与日历工作台」插件已启用。");
    } catch {
      new Notice("无法打开 AI 工作台，请检查 wb-task-calendar-md 插件是否启用。");
    }
  }

  private renderShell(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("bsb-root");

    // Compact Single-Row SketchLab Header
    const header = root.createDiv({ cls: "bsb-header" });
    const titleGroup = header.createDiv({ cls: "bsb-header-left" });

    const titleWrap = titleGroup.createDiv({ cls: "bsb-title-wrap" });
    titleWrap.createSpan({ cls: "bsb-title", text: "脑脑状态控制面板" });

    const tabBar = titleGroup.createDiv({ cls: "bsb-tabs" });
    this.tabButtons.clear();
    const tabs: Array<{ id: "global" | "task"; label: string; icon: IconName }> = [
      { id: "global", label: "全局状态", icon: "globe" },
      { id: "task", label: "单任务状态", icon: "target" },
    ];
    for (const t of tabs) {
      const btn = tabBar.createEl("button", { type: "button", cls: "bsb-tab-btn" });
      makeIconBtnContent(btn, t.icon, t.label, 13);
      btn.toggleClass("is-active", this.plugin.data.activeTab === t.id);
      btn.addEventListener("click", () => this.switchTab(t.id));
      this.tabButtons.set(t.id, btn);
    }

    const headerActions = header.createDiv({ cls: "bsb-header-actions" });

    const syncBtn = headerActions.createEl("button", {
      type: "button",
      cls: "bsb-pill-btn bsb-sync-pill",
    });
    syncBtn.appendChild(createIconSvg("refresh", 12));
    this.statusEl = syncBtn.createSpan({ cls: "bsb-sync-status" });
    this.refreshStatusSummary();
    syncBtn.addEventListener("click", async () => {
      syncBtn.disabled = true;
      syncBtn.addClass("is-spinning");
      try {
        await this.plugin.syncStateDb(true);
        new Notice("已同步个人状态库");
      } finally {
        syncBtn.disabled = false;
        syncBtn.removeClass("is-spinning");
      }
    });

    const openMdBtn = headerActions.createEl("button", {
      type: "button",
      cls: "bsb-pill-btn",
      attr: { title: "打开当前状态.md" },
    });
    makeIconBtnContent(openMdBtn, "file-text", "状态.md", 12);
    openMdBtn.addEventListener("click", async () => {
      const mdPath = normalizePath(`${this.plugin.data.settings.stateDir}/当前状态.md`);
      let file = this.app.vault.getAbstractFileByPath(mdPath);
      if (!(file instanceof TFile)) {
        await this.plugin.syncStateDb(false);
        file = this.app.vault.getAbstractFileByPath(mdPath);
      }
      if (file instanceof TFile) {
        const leaf = this.app.workspace.getLeaf("tab");
        await leaf.openFile(file);
      } else {
        new Notice("状态库文件尚未生成，请先点击同步");
      }
    });

    this.themeToggleBtn = headerActions.createEl("button", {
      type: "button",
      cls: "bsb-pill-btn",
    });
    this.themeToggleBtn.addEventListener("click", () => {
      const curr = this.plugin.data.settings.themeMode === "sketchbook" ? "sketchbook" : "obsidian";
      this.plugin.data.settings.themeMode = curr === "sketchbook" ? "obsidian" : "sketchbook";
      this.applyThemeMode();
      void this.plugin.saveDataOnly();
    });

    this.bodyEl = root.createDiv({ cls: "bsb-main-scroll" });
    this.applyThemeMode();
    this.renderActiveTabBody();
  }

  private renderActiveTabBody(): void {
    this.cleanupWidgets();
    const body = this.bodyEl;
    if (!body) return;
    body.empty();
    this.sliderRowUpdaterMap.clear();
    this.totalQuotaUpdater = null;
    this.snapshotPreEl = null;

    if (this.plugin.data.activeTab === "task") {
      this.renderTaskTab(body);
    } else {
      this.renderGlobalTab(body);
    }
  }

  private renderGlobalTab(parent: HTMLElement): void {
    const container = parent.createDiv({ cls: "bsb-global-wrap" });

    const sliders = this.plugin.data.sliders;
    const byId = new Map(sliders.map((s) => [s.id, s]));

    // Section 1: 身心与时间窗 — Balanced 2×2 tactile bento grid
    const sec1 = container.createDiv({ cls: "bsb-section" });
    sec1.createDiv({ cls: "bsb-section-head" }).createEl("h3", { text: "身心与时间窗" });
    const grid1 = sec1.createDiv({ cls: "bsb-bento-grid" });

    const bodyOrder = ["cog-body-energy", "cog-bandwidth", "cog-time-window"];
    const bodySeen = new Set<string>();
    for (const id of bodyOrder) {
      const s = byId.get(id);
      if (s) {
        bodySeen.add(s.id);
        this.renderGlobalTactileCard(grid1, s, false, getGlobalWidgetMeta(s));
      }
    }
    // 04 · BUTTON — Chunky 3D "盖章记一笔" snapshot push-button
    this.renderStampActionCard(grid1);

    // Render any unexpected extra body_time sliders cleanly
    const extraBody = sliders.filter(
      (s) => s.category === "cognitive" && s.group === "body_time" && !bodySeen.has(s.id),
    );
    for (let i = 0; i < extraBody.length; i++) {
      this.renderGlobalTactileCard(grid1, extraBody[i], false, getGlobalWidgetMeta(extraBody[i], 10 + i));
    }

    // Section 2: 意图与协作状态 — 2-column Bento grid (RADIO spans 2 cols)
    const intentOrder = ["cog-ai-depth", "cog-friction", "cog-goal-clarity", "cog-diverge", "cog-maint-vs-build"];
    const intentSliders: SliderDef[] = [];
    const intentSeen = new Set<string>();
    for (const id of intentOrder) {
      const s = byId.get(id);
      if (s) {
        intentSeen.add(s.id);
        intentSliders.push(s);
      }
    }
    for (const s of sliders) {
      if (s.category === "cognitive" && s.group !== "body_time" && !intentSeen.has(s.id)) {
        intentSliders.push(s);
      }
    }

    if (intentSliders.length > 0) {
      const sec2 = container.createDiv({ cls: "bsb-section" });
      sec2.createDiv({ cls: "bsb-section-head" }).createEl("h3", { text: "意图与协作状态" });
      const grid2 = sec2.createDiv({ cls: "bsb-bento-grid" });
      intentSliders.forEach((s, idx) => {
        this.renderGlobalTactileCard(grid2, s, false, getGlobalWidgetMeta(s, 5 + idx));
      });
    }

    // Section 3: Collapsible Agent Quota Anxiety
    const quotaSliders = sliders.filter((s) => s.category === "quota");
    const quotaSec = container.createDiv({ cls: "bsb-section" });
    const quotaHead = quotaSec.createDiv({ cls: "bsb-section-head" });
    const quotaHeadLeft = quotaHead.createDiv({ cls: "bsb-head-left" });
    quotaHeadLeft.createEl("h3", { text: "Agent 额度焦虑" });

    const collapseBtn = quotaHeadLeft.createEl("button", { type: "button", cls: "bsb-btn-sm" });
    const updateCollapseLabel = () => {
      const collapsed = this.plugin.data.quotaGroup.collapsed;
      makeIconBtnContent(
        collapseBtn,
        collapsed ? "chevron-right" : "chevron-down",
        collapsed ? `展开分项 (${quotaSliders.length})` : "收起分项",
        12,
      );
    };
    updateCollapseLabel();

    const jumpOpsBtn = quotaHead.createEl("button", {
      type: "button",
      cls: "bsb-btn-sm bsb-jump-btn",
      attr: { title: "跳转到 AI 任务规划与日历工作台的镜头2（多机与 Agent 协同）" },
    });
    makeIconBtnContent(jumpOpsBtn, "arrow-up-right", "镜头2 · 多机与Agent", 12);
    jumpOpsBtn.addEventListener("click", () => {
      void this.jumpToWorkbenchOps();
    });

    this.renderTotalQuotaCard(quotaSec);

    const quotaChildren = quotaSec.createDiv({ cls: "bsb-quota-children" });
    quotaChildren.toggleClass("is-hidden", this.plugin.data.quotaGroup.collapsed);
    collapseBtn.addEventListener("click", () => {
      this.plugin.data.quotaGroup.collapsed = !this.plugin.data.quotaGroup.collapsed;
      quotaChildren.toggleClass("is-hidden", this.plugin.data.quotaGroup.collapsed);
      updateCollapseLabel();
      void this.plugin.saveDataOnly();
    });

    const quotaGrid = quotaChildren.createDiv({ cls: "bsb-quota-grid" });
    quotaSliders.forEach((s, idx) => {
      const meta: TactileWidgetMeta = {
        code: `Q${idx + 1} · JELLY`,
        widgetType: "jelly",
        accent: idx % 3 === 0 ? "peach" : idx % 3 === 1 ? "mint" : "lavender",
        tape: "none",
      };
      this.renderGlobalTactileCard(
        quotaGrid,
        s,
        true,
        meta,
        () => {
          if (!this.plugin.data.quotaGroup.manualOverride) {
            this.totalQuotaUpdater?.();
          }
        },
        true,
      );
    });

    const addAgentRow = quotaChildren.createDiv({ cls: "bsb-inline-add bsb-inline-add-row" });
    const agentInput = addAgentRow.createEl("input", {
      type: "text",
      cls: "bsb-mini-input",
      attr: { placeholder: "新 Agent 名称（如 Cursor）" },
    });
    const addAgentBtn = addAgentRow.createEl("button", { type: "button", cls: "bsb-btn-sm" });
    makeIconBtnContent(addAgentBtn, "plus", "添加 Agent", 12);
    const submitAddAgent = () => {
      const target = agentInput.value.trim();
      if (!target) return;
      const newSlider: SliderDef = {
        id: uid("quota"),
        name: "Agent 额度焦虑",
        category: "quota",
        kind: "bipolar",
        target,
        leftLabel: "怕不够用",
        centerLabel: "无焦虑",
        rightLabel: "怕过期用不完",
        value: null,
        note: "",
        ttlHours: 48,
        updatedAt: null,
      };
      this.plugin.data.sliders.push(newSlider);
      agentInput.value = "";
      this.plugin.scheduleSaveAndSync();
      this.renderActiveTabBody();
    };
    addAgentBtn.addEventListener("click", submitAddAgent);
    agentInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) submitAddAgent();
    });

    // Section 4: Custom Sliders
    const customSliders = sliders.filter((s) => s.category === "custom");
    const customSec = container.createDiv({ cls: "bsb-section" });
    const customHead = customSec.createDiv({ cls: "bsb-section-head" });
    customHead.createEl("h3", { text: "自定义滑块" });
    const toggleCustomBtn = customHead.createEl("button", { type: "button", cls: "bsb-btn-sm" });
    makeIconBtnContent(toggleCustomBtn, "plus", "新建自定义滑块", 12);

    const customForm = customSec.createDiv({ cls: "bsb-custom-form is-hidden" });
    toggleCustomBtn.addEventListener("click", () => {
      customForm.toggleClass("is-hidden", !customForm.hasClass("is-hidden"));
    });

    this.renderCustomSliderForm(customForm, (newSlider) => {
      this.plugin.data.sliders.push(newSlider);
      this.plugin.scheduleSaveAndSync();
      this.renderActiveTabBody();
    });

    if (customSliders.length === 0) {
      customSec.createDiv({ cls: "bsb-empty-hint", text: "暂无自定义滑块，可随时按当前需要新建。" });
    } else {
      const customGrid = customSec.createDiv({ cls: "bsb-bento-grid" });
      customSliders.forEach((s, idx) => {
        this.renderGlobalTactileCard(customGrid, s, true, getGlobalWidgetMeta(s, 10 + idx));
      });
    }

    this.renderFooter(container);
  }

  private renderStampActionCard(container: HTMLElement): void {
    const card = container.createDiv({ cls: "bsb-card bsb-stamp-card is-accent-peach" });

    const top = card.createDiv({ cls: "bsb-card-top" });
    const titleBlock = top.createDiv({ cls: "bsb-card-title-block" });
    titleBlock.createSpan({ cls: "bsb-card-code", text: "04 · BUTTON" });
    titleBlock.createSpan({ cls: "bsb-card-title", text: "时间戳留档" });

    this.stampStatusBadgeEl = top.createSpan({
      cls: "bsb-status-pill is-ready",
      text: this.lastStampTime ? `SAVED ${this.lastStampTime}` : "READY",
    });

    const stage = card.createDiv({ cls: "bsb-stamp-stage" });
    this.activeStampHandle = mountPushStampButton(stage, {
      label: "盖章记一笔",
      savedLabel: "已盖章 ✓",
      onPress: async () => {
        await this.plugin.saveSlidersNow();
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, "0");
        const mm = String(now.getMinutes()).padStart(2, "0");
        this.lastStampTime = `${hh}:${mm}`;
        if (this.stampStatusBadgeEl) {
          this.stampStatusBadgeEl.setText(`SAVED ${this.lastStampTime}`);
          this.stampStatusBadgeEl.addClass("is-saved");
          this.stampStatusBadgeEl.removeClass("is-ready");
        }
        if (this.stampCaptionEl) {
          this.stampCaptionEl.setText(`上次盖章 ${this.lastStampTime} · 已写入月度 MD 与 JSONL`);
        }
      },
    });

    const bottom = card.createDiv({ cls: "bsb-card-bottom" });
    this.stampCaptionEl = bottom.createSpan({
      cls: "bsb-value-readout",
      text: this.lastStampTime
        ? `上次盖章 ${this.lastStampTime} · 已写入月度 MD 与 JSONL`
        : "按下按钮，给此刻全局状态盖章存档",
    });
  }

  private renderFooter(container: HTMLElement): void {
    const footer = container.createDiv({ cls: "bsb-footer" });
    const left = footer.createDiv({ cls: "bsb-footer-left" });
    left.createSpan({ cls: "bsb-footer-mono", text: "spring ODE · 0 PNGs" });
    left.createSpan({
      cls: "bsb-footer-paths",
      text: `记录 → ${this.plugin.data.settings.sliderRecordDir} · 状态库 → ${this.plugin.data.settings.stateDir}`,
      attr: {
        title: `原始滑块记录目录：${this.plugin.data.settings.sliderRecordDir}\n个人状态库目录：${this.plugin.data.settings.stateDir}`,
      },
    });

    this.footerDotsEl = footer.createDiv({ cls: "bsb-footer-dots" });
    this.refreshFooterDots();

    const mode = this.plugin.data.settings.themeMode === "sketchbook" ? "sketchbook" : "obsidian";
    this.footerModeTagEl = footer.createSpan({
      cls: "bsb-footer-mono",
      text: mode === "sketchbook" ? "PEACH SODA EDITION" : "OBSIDIAN THEME",
    });
  }

  private renderCustomSliderForm(
    formEl: HTMLElement,
    onCreate: (slider: SliderDef) => void,
    defaultTtl = 12,
  ): void {
    const nameIn = formEl.createEl("input", {
      type: "text",
      attr: { placeholder: "滑块名称（如：熬夜电量）" },
    });
    const kindRow = formEl.createDiv({ cls: "bsb-form-row" });
    const kindSel = kindRow.createEl("select");
    kindSel.createEl("option", { value: "bipolar", text: "双向滑块（左 ↔ 中 ↔ 右）" });
    kindSel.createEl("option", { value: "unipolar", text: "单向滑块（左 → 右）" });

    const ttlSel = kindRow.createEl("select");
    for (const h of TTL_OPTIONS) {
      const opt = ttlSel.createEl("option", { value: String(h), text: `有效 ${formatTtlLabel(h)}` });
      if (h === defaultTtl) opt.selected = true;
    }

    const labelsRow = formEl.createDiv({ cls: "bsb-form-labels" });
    const leftIn = labelsRow.createEl("input", { type: "text", attr: { placeholder: "左端词" } });
    const centerIn = labelsRow.createEl("input", { type: "text", attr: { placeholder: "中间词" } });
    const rightIn = labelsRow.createEl("input", { type: "text", attr: { placeholder: "右端词" } });

    kindSel.addEventListener("change", () => {
      const isUnipolar = kindSel.value === "unipolar";
      centerIn.disabled = isUnipolar;
      centerIn.placeholder = isUnipolar ? "（单向无中间词）" : "中间词";
    });

    const createBtn = formEl.createEl("button", {
      type: "button",
      cls: "bsb-btn bsb-btn-primary",
      text: "添加滑块",
    });
    createBtn.addEventListener("click", () => {
      const name = nameIn.value.trim();
      const leftLabel = leftIn.value.trim() || "低";
      const rightLabel = rightIn.value.trim() || "高";
      const kind = (kindSel.value as SliderKind) || "bipolar";
      if (!name) {
        new Notice("请填写滑块名称");
        return;
      }
      onCreate({
        id: uid("custom"),
        name,
        category: "custom",
        kind,
        leftLabel,
        centerLabel: kind === "bipolar" ? centerIn.value.trim() || "平衡" : undefined,
        rightLabel,
        value: null,
        note: "",
        ttlHours: Number(ttlSel.value) || defaultTtl,
        updatedAt: null,
      });
    });
  }

  private renderTotalQuotaCard(container: HTMLElement): void {
    const qGroup = this.plugin.data.quotaGroup;
    const totalSlider = qGroup.totalSlider;
    const card = container.createDiv({ cls: "bsb-card bsb-total-quota-card is-accent-peach" });

    const top = card.createDiv({ cls: "bsb-card-top" });
    const titleBlock = top.createDiv({ cls: "bsb-card-title-block" });
    titleBlock.createSpan({ cls: "bsb-card-code", text: "QUOTA · SUMMARY" });
    const titleLine = titleBlock.createDiv({ cls: "bsb-card-title-line" });
    titleLine.createSpan({ cls: "bsb-card-title", text: totalSlider.name });
    const modeBadge = titleLine.createSpan({ cls: "bsb-mode-badge" });

    const statusBadge = top.createSpan({ cls: "bsb-status-pill" });

    const widgetWrap = card.createDiv({ cls: "bsb-card-body" });
    let handle!: TactileControlHandle;

    const notePreview = card.createDiv({ cls: "bsb-note-chip is-hidden" });

    const bottom = card.createDiv({ cls: "bsb-card-bottom" });
    const valueText = bottom.createSpan({ cls: "bsb-value-readout" });

    const actions = bottom.createDiv({ cls: "bsb-card-actions" });
    const restoreAutoBtn = actions.createEl("button", {
      type: "button",
      cls: "bsb-icon-btn bsb-restore-btn",
      attr: { title: "切换回根据各 Agent 分项自动计算" },
    });
    makeIconBtnContent(restoreAutoBtn, "rotate-ccw", "恢复自动", 11);

    const drawerBtn = actions.createEl("button", {
      type: "button",
      cls: "bsb-icon-btn",
      attr: { title: "展开/收起备注与有效期" },
    });
    drawerBtn.appendChild(createIconSvg("note", 12));

    const drawer = card.createDiv({ cls: "bsb-card-drawer is-hidden" });
    const ttlSelect = drawer.createEl("select", {
      cls: "bsb-ttl-select",
      attr: { title: "手动模式下有效期" },
    });
    for (const h of TTL_OPTIONS) {
      const opt = ttlSelect.createEl("option", { value: String(h), text: formatTtlLabel(h) });
      if (h === totalSlider.ttlHours) opt.selected = true;
    }
    const noteInput = drawer.createEl("input", {
      type: "text",
      cls: "bsb-note-input",
      attr: { placeholder: "总额度备注（可选）" },
    });
    noteInput.value = totalSlider.note;

    const toggleDrawer = () => {
      const opening = drawer.hasClass("is-hidden");
      drawer.toggleClass("is-hidden", !opening);
      drawerBtn.toggleClass("is-active", opening);
      if (opening) noteInput.focus();
    };
    drawerBtn.addEventListener("click", toggleDrawer);
    notePreview.addEventListener("click", toggleDrawer);

    const updateTotalInPlace = () => {
      const quotaSliders = this.plugin.data.sliders.filter((s) => s.category === "quota");
      const summary = evaluateQuotaTotal(
        quotaSliders,
        totalSlider,
        qGroup.manualOverride,
        Date.now(),
        this.plugin.data.settings.recentExpiredDays,
      );
      const ev = summary.evaluated;

      card.toggleClass("is-unset", ev.status === "unset");
      card.toggleClass("is-expired", ev.status === "recent_expired" || ev.status === "expired");
      card.toggleClass("is-active", ev.status === "active");

      if (summary.mode === "manual") {
        modeBadge.setText("手动");
        modeBadge.addClass("is-manual");
        restoreAutoBtn.removeClass("is-hidden");
        ttlSelect.removeClass("is-hidden");
      } else {
        modeBadge.setText(
          summary.activeAgentCount > 0 ? `自动 · ${summary.activeAgentCount}个` : "自动汇总",
        );
        modeBadge.removeClass("is-manual");
        restoreAutoBtn.addClass("is-hidden");
        ttlSelect.addClass("is-hidden");
      }

      if (ev.status === "unset") {
        statusBadge.setText("未设置");
      } else if (ev.status === "active" && ev.remainingMinutes !== null) {
        statusBadge.setText(formatRemainingDuration(ev.remainingMinutes));
      } else {
        statusBadge.setText("已过期");
      }

      handle.setValue(ev.value);
      valueText.setText(ev.value === null ? "拖动可手动设定，或展开设分项" : ev.positionSummary);

      const trimmedNote = totalSlider.note.trim();
      notePreview.toggleClass("is-hidden", !trimmedNote);
      notePreview.setText(trimmedNote ? `备注：${trimmedNote}` : "");
      drawerBtn.toggleClass("has-note", Boolean(trimmedNote));
    };

    handle = mountTactileWidget(widgetWrap, {
      kind: "bipolar",
      widgetType: "jelly",
      accent: "peach",
      initialValue: totalSlider.value,
      ariaLabel: totalSlider.name,
      leftLabel: totalSlider.leftLabel,
      centerLabel: totalSlider.centerLabel ?? "无焦虑",
      rightLabel: totalSlider.rightLabel,
      onInput: (val) => {
        qGroup.manualOverride = true;
        totalSlider.value = val;
        totalSlider.updatedAt = formatLocalIso(new Date());
        updateTotalInPlace();
        this.plugin.scheduleSaveAndSync();
      },
      onCommit: () => {
        this.plugin.scheduleSaveAndSync();
      },
    });
    this.activeWidgetHandles.push(handle);

    this.totalQuotaUpdater = updateTotalInPlace;
    updateTotalInPlace();

    ttlSelect.addEventListener("change", () => {
      totalSlider.ttlHours = Number(ttlSelect.value) || 48;
      updateTotalInPlace();
      this.plugin.scheduleSaveAndSync();
    });

    noteInput.addEventListener("input", () => {
      totalSlider.note = noteInput.value;
      if (qGroup.manualOverride && totalSlider.value !== null) {
        totalSlider.updatedAt = formatLocalIso(new Date());
      }
      updateTotalInPlace();
      this.plugin.scheduleSaveAndSync();
    });

    restoreAutoBtn.addEventListener("click", () => {
      qGroup.manualOverride = false;
      totalSlider.value = null;
      totalSlider.updatedAt = null;
      updateTotalInPlace();
      this.plugin.scheduleSaveAndSync();
    });
  }

  private renderGlobalTactileCard(
    container: HTMLElement,
    slider: SliderDef,
    deletable: boolean,
    meta: TactileWidgetMeta,
    onChangeSideEffect?: () => void,
    compact = false,
  ): void {
    const classes = ["bsb-card", `is-accent-${meta.accent}`];
    if (compact) classes.push("is-compact");
    if (meta.spanTwo) classes.push("bsb-card-span-2");
    if (meta.tape !== "none") classes.push(`has-tape-${meta.tape}`);

    const card = container.createDiv({ cls: classes.join(" ") });

    const top = card.createDiv({ cls: "bsb-card-top" });
    const titleBlock = top.createDiv({ cls: "bsb-card-title-block" });
    titleBlock.createSpan({ cls: "bsb-card-code", text: meta.code });
    const titleLine = titleBlock.createDiv({ cls: "bsb-card-title-line" });
    titleLine.createSpan({ cls: "bsb-card-title", text: slider.name });
    if (slider.target) {
      titleLine.createSpan({ cls: "bsb-target-badge", text: slider.target });
    }

    const statusBadge = top.createSpan({ cls: "bsb-status-pill" });

    const widgetWrap = card.createDiv({ cls: "bsb-card-body" });
    let handle!: TactileControlHandle;

    const notePreview = card.createDiv({ cls: "bsb-note-chip is-hidden" });

    const bottom = card.createDiv({ cls: "bsb-card-bottom" });
    const valueText = bottom.createSpan({ cls: "bsb-value-readout" });

    const actions = bottom.createDiv({ cls: "bsb-card-actions" });
    const drawerBtn = actions.createEl("button", {
      type: "button",
      cls: "bsb-icon-btn",
      attr: { title: "备注与有效期 (TTL)" },
    });
    drawerBtn.appendChild(createIconSvg("note", 12));

    const clearBtn = actions.createEl("button", {
      type: "button",
      cls: "bsb-icon-btn",
      attr: { title: "清除当前值（回到未设置）" },
    });
    clearBtn.appendChild(createIconSvg("rotate-ccw", 12));

    if (deletable) {
      const delBtn = actions.createEl("button", {
        type: "button",
        cls: "bsb-icon-btn bsb-danger-text",
        attr: { title: "删除此滑块" },
      });
      delBtn.appendChild(createIconSvg("x", 12));
      delBtn.addEventListener("click", () => {
        const idx = this.plugin.data.sliders.findIndex((x) => x.id === slider.id);
        if (idx >= 0) {
          this.plugin.data.sliders.splice(idx, 1);
          this.plugin.scheduleSaveAndSync();
          this.renderActiveTabBody();
        }
      });
    }

    // Progressive-disclosure drawer for TTL & optional note
    const drawer = card.createDiv({ cls: "bsb-card-drawer is-hidden" });
    const ttlSelect = drawer.createEl("select", {
      cls: "bsb-ttl-select",
      attr: { title: "有效期 (TTL)" },
    });
    for (const h of TTL_OPTIONS) {
      const opt = ttlSelect.createEl("option", { value: String(h), text: formatTtlLabel(h) });
      if (h === slider.ttlHours) opt.selected = true;
    }
    if (!TTL_OPTIONS.includes(slider.ttlHours)) {
      const customOpt = ttlSelect.createEl("option", {
        value: String(slider.ttlHours),
        text: formatTtlLabel(slider.ttlHours),
      });
      customOpt.selected = true;
    }
    const noteInput = drawer.createEl("input", {
      type: "text",
      cls: "bsb-note-input",
      attr: { placeholder: "可选短备注…" },
    });
    noteInput.value = slider.note;

    const toggleDrawer = () => {
      const opening = drawer.hasClass("is-hidden");
      drawer.toggleClass("is-hidden", !opening);
      drawerBtn.toggleClass("is-active", opening);
      if (opening) noteInput.focus();
    };
    drawerBtn.addEventListener("click", toggleDrawer);
    notePreview.addEventListener("click", toggleDrawer);

    const updateRowInPlace = () => {
      const evalRes = evaluateSlider(
        slider,
        Date.now(),
        this.plugin.data.settings.recentExpiredDays,
      );
      card.toggleClass("is-unset", evalRes.status === "unset");
      card.toggleClass("is-expired", evalRes.status === "recent_expired" || evalRes.status === "expired");
      card.toggleClass("is-active", evalRes.status === "active");

      if (evalRes.status === "unset") {
        statusBadge.setText("未设置");
      } else if (evalRes.status === "active" && evalRes.remainingMinutes !== null) {
        statusBadge.setText(formatRemainingDuration(evalRes.remainingMinutes));
      } else {
        statusBadge.setText("已过期");
      }

      valueText.setText(slider.value === null ? "未记录 · 轻触控件" : describeSliderPosition(slider));
      clearBtn.disabled = slider.value === null;

      const trimmedNote = slider.note.trim();
      notePreview.toggleClass("is-hidden", !trimmedNote);
      notePreview.setText(trimmedNote ? `备注：${trimmedNote}` : "");
      drawerBtn.toggleClass("has-note", Boolean(trimmedNote));
    };

    const recordHistoryDebounced = () => {
      const oldTimer = this.historyTimers.get(slider.id);
      if (oldTimer) window.clearTimeout(oldTimer);
      const timer = window.setTimeout(() => {
        this.historyTimers.delete(slider.id);
        if (slider.value === null) return;
        this.plugin.data.history.push({
          sliderId: slider.id,
          name: slider.name,
          target: slider.target,
          value: slider.value,
          note: slider.note.trim() || undefined,
          at: slider.updatedAt ?? formatLocalIso(new Date()),
        });
        if (this.plugin.data.history.length > 200) {
          this.plugin.data.history = this.plugin.data.history.slice(-200);
        }
        this.plugin.scheduleSaveAndSync();
      }, 1500);
      this.historyTimers.set(slider.id, timer);
    };

    handle = mountTactileWidget(widgetWrap, {
      kind: slider.kind,
      widgetType: meta.widgetType,
      accent: meta.accent,
      initialValue: slider.value,
      ariaLabel: slider.target ? `${slider.name} ${slider.target}` : slider.name,
      leftLabel: slider.leftLabel,
      centerLabel: slider.centerLabel,
      rightLabel: slider.rightLabel,
      radioStops: meta.radioStops,
      expressionMode: meta.expressionMode,
      invertDisplayPercent: meta.invertDisplayPercent,
      seed: hashSeed(slider.id),
      onInput: (val) => {
        slider.value = val;
        slider.updatedAt = formatLocalIso(new Date());
        updateRowInPlace();
        onChangeSideEffect?.();
        this.refreshFooterDots();
        this.plugin.scheduleSaveAndSync();
      },
      onCommit: () => {
        recordHistoryDebounced();
      },
    });
    this.activeWidgetHandles.push(handle);

    this.sliderRowUpdaterMap.set(slider.id, updateRowInPlace);
    updateRowInPlace();

    ttlSelect.addEventListener("change", () => {
      slider.ttlHours = Number(ttlSelect.value) || 24;
      updateRowInPlace();
      onChangeSideEffect?.();
      this.refreshFooterDots();
      this.plugin.scheduleSaveAndSync();
    });

    noteInput.addEventListener("input", () => {
      slider.note = noteInput.value;
      if (slider.value === null && slider.note.trim().length > 0) {
        slider.value = 0;
        slider.updatedAt = formatLocalIso(new Date());
        handle.setValue(0);
      } else if (slider.value !== null) {
        slider.updatedAt = formatLocalIso(new Date());
      }
      updateRowInPlace();
      onChangeSideEffect?.();
      this.refreshFooterDots();
      this.plugin.scheduleSaveAndSync();
    });

    clearBtn.addEventListener("click", () => {
      slider.value = null;
      slider.updatedAt = null;
      slider.note = "";
      noteInput.value = "";
      handle.setValue(null);
      updateRowInPlace();
      onChangeSideEffect?.();
      this.refreshFooterDots();
      this.plugin.scheduleSaveAndSync();
    });
  }

  // ======================== TAB 2: TASK PANEL ========================

  private async loadSortingBoardData(): Promise<{
    zones: ImportedSortingZone[];
    cards: ImportedSortingCard[];
  }> {
    type ScratchpadPluginShape = {
      data?: {
        sortingBoard?: {
          zones?: ImportedSortingZone[];
          cards?: ImportedSortingCard[];
        };
      };
    };
    const appWithPlugins = this.app as unknown as {
      plugins?: { plugins?: Record<string, ScratchpadPluginShape> };
    };
    const liveBoard = appWithPlugins.plugins?.plugins?.["brain-scratchpad"]?.data?.sortingBoard;
    if (liveBoard && Array.isArray(liveBoard.cards)) {
      return {
        zones: Array.isArray(liveBoard.zones) ? liveBoard.zones : [],
        cards: liveBoard.cards,
      };
    }

    const dataPath = normalizePath(`${this.app.vault.configDir}/plugins/brain-scratchpad/data.json`);
    try {
      const raw = await this.app.vault.adapter.read(dataPath);
      const parsed = JSON.parse(raw) as {
        sortingBoard?: { zones?: ImportedSortingZone[]; cards?: ImportedSortingCard[] };
      };
      return {
        zones: Array.isArray(parsed.sortingBoard?.zones) ? parsed.sortingBoard!.zones! : [],
        cards: Array.isArray(parsed.sortingBoard?.cards) ? parsed.sortingBoard!.cards! : [],
      };
    } catch {
      return { zones: [], cards: [] };
    }
  }

  private async pickFromSortingBoard(): Promise<void> {
    const { zones, cards } = await this.loadSortingBoardData();
    if (cards.length === 0) {
      new Notice("「脑草稿 · 杂物分类板」里还没有卡片，请先添加或导入卡片。");
      return;
    }

    const zoneMap = new Map(zones.map((z) => [z.id, z]));
    const choices: SortingCardChoice[] = cards.map((card) => ({
      card,
      zone: card.zoneId ? zoneMap.get(card.zoneId) ?? null : null,
    }));

    new SortingCardPickerModal(this.app, choices, ({ card, zone }) => {
      const nowIso = formatLocalIso(new Date());
      const panel = createTaskPanelFromSortingCard(card, zone, nowIso);
      this.plugin.data.taskPanels.push(panel);
      this.plugin.data.activeTaskId = panel.id;
      this.plugin.scheduleSaveOnly();
      this.renderActiveTabBody();
      if (zone) {
        new Notice(`已从「${zone.title}」导入并预设滑块，可按实际感受微调`);
      } else {
        new Notice("已从「思绪浅滩」导入任务");
      }
    }).open();
  }

  private async pickTodoAsTask(): Promise<void> {
    const rawTodos = await collectRecentTodos(this.app, this.plugin.data.settings);
    const parsed = rawTodos
      .map(parseTodoMarkdown)
      .filter((t): t is ParsedTodoSummary => t !== null)
      .sort((a, b) => b.mtime.localeCompare(a.mtime));

    if (parsed.length === 0) {
      new Notice("暂无近期活跃待办");
      return;
    }

    new TodoTaskPickerModal(this.app, parsed, (todo) => {
      const existing = this.plugin.data.taskPanels.find((t) => t.title === todo.title);
      if (existing) {
        this.plugin.data.activeTaskId = existing.id;
      } else {
        const panel = createTaskPanel(todo.title);
        if (todo.summary) panel.background = todo.summary;
        this.plugin.data.taskPanels.push(panel);
        this.plugin.data.activeTaskId = panel.id;
      }
      this.plugin.scheduleSaveOnly();
      this.renderActiveTabBody();
    }).open();
  }

  private renderTaskTab(parent: HTMLElement): void {
    if (this.plugin.data.taskPanels.length === 0) {
      const starter = createTaskPanel("当前临时任务", "task-default");
      this.plugin.data.taskPanels.push(starter);
      this.plugin.data.activeTaskId = starter.id;
    }
    const task = this.getActiveTaskPanel()!;
    this.plugin.data.activeTaskId = task.id;

    const wrap = parent.createDiv({ cls: "bsb-task-wrap" });

    // Hand-drawn compact top selector bar
    const topBar = wrap.createDiv({ cls: "bsb-task-topbar" });
    const selectorGroup = topBar.createDiv({ cls: "bsb-tool-group" });
    selectorGroup.createSpan({ cls: "bsb-card-code", text: "TASK" });

    const taskSelect = selectorGroup.createEl("select", { cls: "bsb-task-select" });
    for (const p of this.plugin.data.taskPanels) {
      const opt = taskSelect.createEl("option", { value: p.id, text: p.title });
      if (p.id === task.id) opt.selected = true;
    }
    taskSelect.addEventListener("change", () => {
      this.plugin.data.activeTaskId = taskSelect.value;
      this.plugin.scheduleSaveOnly();
      this.renderActiveTabBody();
    });

    const newTaskInput = selectorGroup.createEl("input", {
      type: "text",
      cls: "bsb-mini-input",
      attr: { placeholder: "输入新任务名…" },
    });
    const newTaskBtn = selectorGroup.createEl("button", { type: "button", cls: "bsb-btn-sm" });
    makeIconBtnContent(newTaskBtn, "plus", "新建", 12);
    const submitNewTask = () => {
      const title = newTaskInput.value.trim();
      if (!title) return;
      const created = createTaskPanel(title);
      this.plugin.data.taskPanels.push(created);
      this.plugin.data.activeTaskId = created.id;
      this.plugin.scheduleSaveOnly();
      this.renderActiveTabBody();
    };
    newTaskBtn.addEventListener("click", submitNewTask);
    newTaskInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) submitNewTask();
    });

    const pickTodoBtn = selectorGroup.createEl("button", { type: "button", cls: "bsb-btn-sm" });
    makeIconBtnContent(pickTodoBtn, "layers", "从待办选", 12);
    pickTodoBtn.addEventListener("click", () => {
      void this.pickTodoAsTask();
    });

    const pickBoardBtn = selectorGroup.createEl("button", {
      type: "button",
      cls: "bsb-btn-sm bsb-jump-btn",
      attr: { title: "从「脑草稿 · 杂物分类板」导入卡片并按所在区域自动预设滑块" },
    });
    makeIconBtnContent(pickBoardBtn, "arrow-up-right", "从分类板引入", 12);
    pickBoardBtn.addEventListener("click", () => {
      void this.pickFromSortingBoard();
    });

    const rightBtns = topBar.createDiv({ cls: "bsb-tool-group" });
    const resetBtn = rightBtns.createEl("button", { type: "button", cls: "bsb-btn-sm" });
    makeIconBtnContent(resetBtn, "rotate-ccw", "重置", 12);
    resetBtn.addEventListener("click", () => {
      for (const s of task.sliders) {
        s.value = null;
        s.note = "";
        s.updatedAt = null;
      }
      task.updatedAt = formatLocalIso(new Date());
      this.plugin.scheduleSaveOnly();
      this.renderActiveTabBody();
    });

    const delTaskBtn = rightBtns.createEl("button", {
      type: "button",
      cls: "bsb-btn-sm bsb-danger-text",
      attr: { title: "删除此任务" },
    });
    makeIconBtnContent(delTaskBtn, "trash", "删除", 12);
    delTaskBtn.disabled = this.plugin.data.taskPanels.length <= 1;
    delTaskBtn.addEventListener("click", () => {
      if (this.plugin.data.taskPanels.length <= 1) return;
      this.plugin.data.taskPanels = this.plugin.data.taskPanels.filter((p) => p.id !== task.id);
      this.plugin.data.activeTaskId = this.plugin.data.taskPanels[0].id;
      this.plugin.scheduleSaveOnly();
      this.renderActiveTabBody();
    });

    // Container-responsive 2-column grid
    const grid = wrap.createDiv({ cls: "bsb-task-grid" });
    const leftCol = grid.createDiv({ cls: "bsb-task-left" });
    const rightCol = grid.createDiv({ cls: "bsb-task-right" });

    // Optional Task Context Card
    const ctxCard = leftCol.createDiv({ cls: "bsb-card bsb-context-card" });
    const ctxTop = ctxCard.createDiv({ cls: "bsb-card-top" });
    const ctxTitle = ctxTop.createDiv({ cls: "bsb-card-title-block" });
    ctxTitle.createSpan({ cls: "bsb-card-code", text: "CONTEXT" });
    ctxTitle.createSpan({ cls: "bsb-card-title", text: "任务便签（可选）" });

    const titleEditRow = ctxCard.createDiv({ cls: "bsb-context-row" });
    titleEditRow.createSpan({ cls: "bsb-context-label", text: "任务标题" });
    const titleIn = titleEditRow.createEl("input", { type: "text", cls: "bsb-context-input" });
    titleIn.value = task.title;
    titleIn.addEventListener("input", () => {
      task.title = titleIn.value || "未命名任务";
      task.updatedAt = formatLocalIso(new Date());
      const selOpt = taskSelect.querySelector(`option[value="${task.id}"]`);
      if (selOpt) selOpt.textContent = task.title;
      this.refreshTaskSnapshotPreview();
      this.plugin.scheduleSaveOnly();
    });

    const bgRow = ctxCard.createDiv({ cls: "bsb-context-row" });
    bgRow.createSpan({ cls: "bsb-context-label", text: "背景 / 卡点" });
    const bgIn = bgRow.createEl("textarea", {
      cls: "bsb-context-textarea",
      attr: { rows: "2", placeholder: "可选：一句话说明卡在哪或背景（只作背景，不强制）" },
    });
    bgIn.value = task.background;
    bgIn.addEventListener("input", () => {
      task.background = bgIn.value;
      task.updatedAt = formatLocalIso(new Date());
      this.refreshTaskSnapshotPreview();
      this.plugin.scheduleSaveOnly();
    });

    const expRow = ctxCard.createDiv({ cls: "bsb-context-row" });
    expRow.createSpan({ cls: "bsb-context-label", text: "本轮期望" });
    const expIn = expRow.createEl("input", {
      type: "text",
      cls: "bsb-context-input",
      attr: { placeholder: "可选：这一轮希望 Agent 帮你到哪一步" },
    });
    expIn.value = task.expectedOutput;
    expIn.addEventListener("input", () => {
      task.expectedOutput = expIn.value;
      task.updatedAt = formatLocalIso(new Date());
      this.refreshTaskSnapshotPreview();
      this.plugin.scheduleSaveOnly();
    });

    // Task Tactile Widgets Grid
    const slidersSec = leftCol.createDiv({ cls: "bsb-section" });
    const slidersHead = slidersSec.createDiv({ cls: "bsb-section-head" });
    slidersHead.createEl("h3", { text: "针对此任务的状态控件" });
    const addTaskSliderBtn = slidersHead.createEl("button", { type: "button", cls: "bsb-btn-sm" });
    makeIconBtnContent(addTaskSliderBtn, "plus", "添加任务滑块", 12);

    const taskCustomForm = slidersSec.createDiv({ cls: "bsb-custom-form is-hidden" });
    addTaskSliderBtn.addEventListener("click", () => {
      taskCustomForm.toggleClass("is-hidden", !taskCustomForm.hasClass("is-hidden"));
    });
    this.renderCustomSliderForm(
      taskCustomForm,
      (newSlider) => {
        task.sliders.push(newSlider);
        task.updatedAt = formatLocalIso(new Date());
        this.plugin.scheduleSaveOnly();
        this.renderActiveTabBody();
      },
      24,
    );

    const builtInTaskIds = new Set([
      "task-motivation",
      "task-familiarity",
      "task-stuck",
      "task-depth",
      "task-agent-role",
      "task-quota-willing",
    ]);

    const taskGrid = slidersSec.createDiv({ cls: "bsb-bento-grid" });
    task.sliders.forEach((slider, idx) => {
      this.renderTaskTactileCard(
        taskGrid,
        task,
        slider,
        !builtInTaskIds.has(slider.id),
        getTaskWidgetMeta(slider, idx + 1),
      );
    });

    // Right Column: Taped Snapshot Card
    const snapCard = rightCol.createDiv({ cls: "bsb-card bsb-snapshot-card has-tape-peach" });
    const snapHead = snapCard.createDiv({ cls: "bsb-snapshot-head" });
    const snapTitleBlock = snapHead.createDiv({ cls: "bsb-card-title-block" });
    snapTitleBlock.createSpan({ cls: "bsb-card-code", text: "SNAPSHOT" });
    snapTitleBlock.createEl("h3", { cls: "bsb-card-title", text: "任务状态快照" });

    const toggleLabel = snapHead.createEl("label", { cls: "bsb-checkbox-label" });
    const includeCb = toggleLabel.createEl("input", { type: "checkbox" });
    includeCb.checked = task.includeGlobalContext;
    toggleLabel.createSpan({ text: "附带全局状态" });
    includeCb.addEventListener("change", () => {
      task.includeGlobalContext = includeCb.checked;
      task.updatedAt = formatLocalIso(new Date());
      this.refreshTaskSnapshotPreview();
      this.plugin.scheduleSaveOnly();
    });

    this.snapshotPreEl = snapCard.createEl("pre", { cls: "bsb-snapshot-preview" });
    this.refreshTaskSnapshotPreview();

    const snapActions = snapCard.createDiv({ cls: "bsb-snapshot-actions" });
    const copyBtn = snapActions.createEl("button", {
      type: "button",
      cls: "bsb-btn bsb-btn-primary",
    });
    makeIconBtnContent(copyBtn, "copy", "一键复制快照", 13);
    copyBtn.addEventListener("click", async () => {
      const text = renderTaskSnapshotMarkdown(task, this.plugin.data, new Date());
      try {
        await navigator.clipboard.writeText(text);
        makeIconBtnContent(copyBtn, "check", "已复制 ✓", 13);
        new Notice("已复制任务状态快照，可直接粘贴给 Agent");
        window.setTimeout(() => {
          makeIconBtnContent(copyBtn, "copy", "一键复制快照", 13);
        }, 1800);
      } catch {
        new Notice("复制失败，请手动选中上方快照复制");
      }
    });

    const saveTaskBtn = snapActions.createEl("button", { type: "button", cls: "bsb-btn" });
    makeIconBtnContent(saveTaskBtn, "stamp", "保存记录", 13);
    saveTaskBtn.addEventListener("click", async () => {
      saveTaskBtn.disabled = true;
      try {
        await this.plugin.saveTaskRecordNow(task);
      } finally {
        saveTaskBtn.disabled = false;
      }
    });

    this.renderFooter(wrap);
  }

  private renderTaskTactileCard(
    container: HTMLElement,
    task: TaskStatePanel,
    slider: SliderDef,
    deletable: boolean,
    meta: TactileWidgetMeta,
  ): void {
    const classes = ["bsb-card", `is-accent-${meta.accent}`];
    if (meta.spanTwo) classes.push("bsb-card-span-2");
    if (meta.tape !== "none") classes.push(`has-tape-${meta.tape}`);
    const card = container.createDiv({ cls: classes.join(" ") });

    const top = card.createDiv({ cls: "bsb-card-top" });
    const titleBlock = top.createDiv({ cls: "bsb-card-title-block" });
    titleBlock.createSpan({ cls: "bsb-card-code", text: meta.code });
    titleBlock.createSpan({ cls: "bsb-card-title", text: slider.name });

    const statusBadge = top.createSpan({ cls: "bsb-status-pill" });

    const widgetWrap = card.createDiv({ cls: "bsb-card-body" });
    let handle!: TactileControlHandle;

    const notePreview = card.createDiv({ cls: "bsb-note-chip is-hidden" });

    const bottom = card.createDiv({ cls: "bsb-card-bottom" });
    const valueText = bottom.createSpan({ cls: "bsb-value-readout" });

    const actions = bottom.createDiv({ cls: "bsb-card-actions" });
    const drawerBtn = actions.createEl("button", {
      type: "button",
      cls: "bsb-icon-btn",
      attr: { title: "补充说明" },
    });
    drawerBtn.appendChild(createIconSvg("note", 12));

    const clearBtn = actions.createEl("button", {
      type: "button",
      cls: "bsb-icon-btn",
      attr: { title: "置空" },
    });
    clearBtn.appendChild(createIconSvg("rotate-ccw", 12));

    if (deletable) {
      const delBtn = actions.createEl("button", {
        type: "button",
        cls: "bsb-icon-btn bsb-danger-text",
        attr: { title: "删除此滑块" },
      });
      delBtn.appendChild(createIconSvg("x", 12));
      delBtn.addEventListener("click", () => {
        task.sliders = task.sliders.filter((x) => x.id !== slider.id);
        task.updatedAt = formatLocalIso(new Date());
        this.plugin.scheduleSaveOnly();
        this.renderActiveTabBody();
      });
    }

    const drawer = card.createDiv({ cls: "bsb-card-drawer is-hidden" });
    const noteInput = drawer.createEl("input", {
      type: "text",
      cls: "bsb-note-input",
      attr: { placeholder: "可选补充说明…" },
    });
    noteInput.value = slider.note;

    const toggleDrawer = () => {
      const opening = drawer.hasClass("is-hidden");
      drawer.toggleClass("is-hidden", !opening);
      drawerBtn.toggleClass("is-active", opening);
      if (opening) noteInput.focus();
    };
    drawerBtn.addEventListener("click", toggleDrawer);
    notePreview.addEventListener("click", toggleDrawer);

    const updateRow = () => {
      const isUnset = slider.value === null;
      card.toggleClass("is-unset", isUnset);
      card.toggleClass("is-active", !isUnset);
      statusBadge.setText(isUnset ? "未设置" : `${slider.value! > 0 && slider.kind === "bipolar" ? "+" : ""}${slider.value}`);
      valueText.setText(isUnset ? "未记录 · 轻触控件" : describeSliderPosition(slider));
      clearBtn.disabled = isUnset;

      const trimmedNote = slider.note.trim();
      notePreview.toggleClass("is-hidden", !trimmedNote);
      notePreview.setText(trimmedNote ? `备注：${trimmedNote}` : "");
      drawerBtn.toggleClass("has-note", Boolean(trimmedNote));
    };

    handle = mountTactileWidget(widgetWrap, {
      kind: slider.kind,
      widgetType: meta.widgetType,
      accent: meta.accent,
      initialValue: slider.value,
      ariaLabel: slider.name,
      leftLabel: slider.leftLabel,
      centerLabel: slider.centerLabel,
      rightLabel: slider.rightLabel,
      radioStops: meta.radioStops,
      expressionMode: meta.expressionMode,
      invertDisplayPercent: meta.invertDisplayPercent,
      seed: hashSeed(slider.id),
      onInput: (val) => {
        const now = formatLocalIso(new Date());
        slider.value = val;
        slider.updatedAt = now;
        task.updatedAt = now;
        updateRow();
        this.refreshTaskSnapshotPreview();
        this.plugin.scheduleSaveOnly();
      },
    });
    this.activeWidgetHandles.push(handle);

    updateRow();

    noteInput.addEventListener("input", () => {
      const now = formatLocalIso(new Date());
      slider.note = noteInput.value;
      if (slider.value === null && slider.note.trim().length > 0) {
        slider.value = 0;
        slider.updatedAt = now;
        handle.setValue(0);
      }
      task.updatedAt = now;
      updateRow();
      this.refreshTaskSnapshotPreview();
      this.plugin.scheduleSaveOnly();
    });

    clearBtn.addEventListener("click", () => {
      slider.value = null;
      slider.note = "";
      slider.updatedAt = null;
      noteInput.value = "";
      handle.setValue(null);
      task.updatedAt = formatLocalIso(new Date());
      updateRow();
      this.refreshTaskSnapshotPreview();
      this.plugin.scheduleSaveOnly();
    });
  }
}

function hashSeed(id: string): number {
  let h = 17;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) % 997;
  }
  return h;
}
