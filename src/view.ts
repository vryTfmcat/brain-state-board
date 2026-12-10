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
import { mountGaugeSlider } from "./gauge-slider.ts";
import {
  describeSliderPosition,
  evaluateQuotaTotal,
  evaluateSlider,
  formatLocalIso,
  formatRemainingDuration,
  parseTodoMarkdown,
  renderTaskSnapshotMarkdown,
} from "./state-compiler.ts";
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
    const zoneLabel = item.zone ? item.zone.title : "🌊 思绪浅滩";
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
  private tabButtons = new Map<"global" | "task", HTMLButtonElement>();
  private sliderRowUpdaterMap = new Map<string, () => void>();
  private totalQuotaUpdater: (() => void) | null = null;
  private snapshotPreEl: HTMLElement | null = null;
  private historyTimers = new Map<string, number>();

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
    for (const timer of this.historyTimers.values()) {
      window.clearTimeout(timer);
    }
    this.historyTimers.clear();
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
      this.statusEl.setText("尚未同步状态库");
      return;
    }
    this.statusEl.setText(
      `已同步 ${summary.timeText} · 有效滑块 ${summary.activeSliders} · 日记 ${summary.diaries} 天 · 待办 ${summary.todos} 条`,
    );
  }

  public refreshSliderBadges(): void {
    for (const updater of this.sliderRowUpdaterMap.values()) {
      updater();
    }
    this.totalQuotaUpdater?.();
    this.refreshStatusSummary();
    this.refreshTaskSnapshotPreview();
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

    // Top Header
    const header = root.createDiv({ cls: "bsb-header" });
    const titleGroup = header.createDiv({ cls: "bsb-header-left" });
    titleGroup.createSpan({ cls: "bsb-title", text: "脑脑仪表盘" });

    const tabBar = titleGroup.createDiv({ cls: "bsb-tabs" });
    this.tabButtons.clear();
    const tabs: Array<{ id: "global" | "task"; label: string }> = [
      { id: "global", label: "🌐 全局状态" },
      { id: "task", label: "🎯 单任务状态" },
    ];
    for (const t of tabs) {
      const btn = tabBar.createEl("button", { cls: "bsb-tab-btn", text: t.label });
      btn.toggleClass("is-active", this.plugin.data.activeTab === t.id);
      btn.addEventListener("click", () => this.switchTab(t.id));
      this.tabButtons.set(t.id, btn);
    }

    this.statusEl = titleGroup.createSpan({ cls: "bsb-sync-status" });
    this.refreshStatusSummary();

    const headerActions = header.createDiv({ cls: "bsb-header-actions" });
    const syncBtn = headerActions.createEl("button", { cls: "bsb-btn", text: "立即同步" });
    syncBtn.addEventListener("click", async () => {
      syncBtn.disabled = true;
      try {
        await this.plugin.syncStateDb(true);
        new Notice("已同步个人状态库");
      } finally {
        syncBtn.disabled = false;
      }
    });

    const openMdBtn = headerActions.createEl("button", { cls: "bsb-btn", text: "查看当前状态.md" });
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

    this.bodyEl = root.createDiv({ cls: "bsb-main-scroll" });
    this.renderActiveTabBody();
  }

  private renderActiveTabBody(): void {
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

    // Sticky top bar
    const subBar = container.createDiv({ cls: "bsb-left-subbar" });
    subBar.createSpan({
      cls: "bsb-subbar-hint",
      text: `原始滑块记录 → ${this.plugin.data.settings.sliderRecordDir} · 状态库 → ${this.plugin.data.settings.stateDir}`,
    });
    const saveSlidersBtn = subBar.createEl("button", {
      cls: "bsb-btn bsb-btn-primary",
      text: "📌 时间戳保存滑块记录",
    });
    saveSlidersBtn.addEventListener("click", async () => {
      saveSlidersBtn.disabled = true;
      try {
        await this.plugin.saveSlidersNow();
      } finally {
        saveSlidersBtn.disabled = false;
      }
    });

    const sliders = this.plugin.data.sliders;
    const bodyTimeSliders = sliders.filter((s) => s.category === "cognitive" && s.group === "body_time");
    const intentCollabSliders = sliders.filter(
      (s) => s.category === "cognitive" && s.group !== "body_time",
    );
    const quotaSliders = sliders.filter((s) => s.category === "quota");
    const customSliders = sliders.filter((s) => s.category === "custom");

    // Section 1: 身心与时间窗
    if (bodyTimeSliders.length > 0) {
      const sec1 = container.createDiv({ cls: "bsb-section" });
      sec1.createDiv({ cls: "bsb-section-head" }).createEl("h3", { text: "身心与时间窗" });
      for (const s of bodyTimeSliders) {
        this.renderGlobalSliderRow(sec1, s, false);
      }
    }

    // Section 2: 意图与推进状态
    if (intentCollabSliders.length > 0) {
      const sec2 = container.createDiv({ cls: "bsb-section" });
      sec2.createDiv({ cls: "bsb-section-head" }).createEl("h3", { text: "意图与推进状态" });
      for (const s of intentCollabSliders) {
        this.renderGlobalSliderRow(sec2, s, false);
      }
    }

    // Section 3: Collapsible Agent Quota Anxiety
    const quotaSec = container.createDiv({ cls: "bsb-section" });
    const quotaHead = quotaSec.createDiv({ cls: "bsb-section-head" });
    const quotaHeadLeft = quotaHead.createDiv({ cls: "bsb-head-left" });
    quotaHeadLeft.createEl("h3", { text: "Agent 额度焦虑" });

    const collapseBtn = quotaHeadLeft.createEl("button", { cls: "bsb-btn-sm" });
    const updateCollapseLabel = () => {
      const collapsed = this.plugin.data.quotaGroup.collapsed;
      collapseBtn.setText(collapsed ? `▸ 展开分项 (${quotaSliders.length})` : "▾ 收起分项");
    };
    updateCollapseLabel();

    const jumpOpsBtn = quotaHead.createEl("button", {
      cls: "bsb-btn-sm bsb-jump-btn",
      text: "↗ 镜头2·多机与Agent",
      attr: { title: "跳转到 AI 任务规划与日历工作台的镜头2（多机与 Agent 协同）" },
    });
    jumpOpsBtn.addEventListener("click", () => {
      void this.jumpToWorkbenchOps();
    });

    this.renderTotalQuotaRow(quotaSec);

    const quotaChildren = quotaSec.createDiv({ cls: "bsb-quota-children" });
    quotaChildren.toggleClass("is-hidden", this.plugin.data.quotaGroup.collapsed);
    collapseBtn.addEventListener("click", () => {
      this.plugin.data.quotaGroup.collapsed = !this.plugin.data.quotaGroup.collapsed;
      quotaChildren.toggleClass("is-hidden", this.plugin.data.quotaGroup.collapsed);
      updateCollapseLabel();
      void this.plugin.saveDataOnly();
    });

    const addAgentRow = quotaChildren.createDiv({ cls: "bsb-inline-add bsb-inline-add-row" });
    const agentInput = addAgentRow.createEl("input", {
      type: "text",
      cls: "bsb-mini-input",
      attr: { placeholder: "新 Agent 名称（如 Cursor）" },
    });
    const addAgentBtn = addAgentRow.createEl("button", { cls: "bsb-btn-sm", text: "+ 添加 Agent" });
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

    for (const s of quotaSliders) {
      this.renderGlobalSliderRow(quotaChildren, s, true, () => {
        if (!this.plugin.data.quotaGroup.manualOverride) {
          this.totalQuotaUpdater?.();
        }
      });
    }

    // Section 4: Custom Sliders
    const customSec = container.createDiv({ cls: "bsb-section" });
    const customHead = customSec.createDiv({ cls: "bsb-section-head" });
    customHead.createEl("h3", { text: "自定义滑块" });
    const toggleCustomBtn = customHead.createEl("button", { cls: "bsb-btn-sm", text: "+ 新建自定义滑块" });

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
      for (const s of customSliders) {
        this.renderGlobalSliderRow(customSec, s, true);
      }
    }
  }

  private renderCustomSliderForm(
    formEl: HTMLElement,
    onCreate: (slider: SliderDef) => void,
    defaultTtl = 12,
  ): void {
    const nameIn = formEl.createEl("input", { type: "text", attr: { placeholder: "滑块名称（如：熬夜电量）" } });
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

    const createBtn = formEl.createEl("button", { cls: "bsb-btn bsb-btn-primary", text: "添加滑块" });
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

  private renderTotalQuotaRow(container: HTMLElement): void {
    const qGroup = this.plugin.data.quotaGroup;
    const totalSlider = qGroup.totalSlider;
    const card = container.createDiv({ cls: "bsb-slider-card bsb-total-quota-card" });

    const top = card.createDiv({ cls: "bsb-slider-top" });
    const titleWrap = top.createDiv({ cls: "bsb-slider-title-wrap" });
    titleWrap.createSpan({ cls: "bsb-slider-name", text: totalSlider.name });
    const modeBadge = titleWrap.createSpan({ cls: "bsb-mode-badge" });

    const metaWrap = top.createDiv({ cls: "bsb-slider-meta" });
    const statusBadge = metaWrap.createSpan({ cls: "bsb-ttl-badge" });

    const ttlSelect = metaWrap.createEl("select", { cls: "bsb-ttl-select", attr: { title: "手动模式下有效期" } });
    for (const h of TTL_OPTIONS) {
      const opt = ttlSelect.createEl("option", { value: String(h), text: formatTtlLabel(h) });
      if (h === totalSlider.ttlHours) opt.selected = true;
    }

    const restoreAutoBtn = metaWrap.createEl("button", {
      cls: "bsb-icon-btn bsb-restore-btn",
      text: "恢复自动",
      attr: { title: "切换回根据各 Agent 分项自动计算" },
    });

    let gaugeHandle!: ReturnType<typeof mountGaugeSlider>;

    const labels = card.createDiv({ cls: "bsb-axis-labels" });
    labels.createSpan({ cls: "bsb-axis-left", text: totalSlider.leftLabel });
    labels.createSpan({ cls: "bsb-axis-center", text: totalSlider.centerLabel ?? "无焦虑" });
    labels.createSpan({ cls: "bsb-axis-right", text: totalSlider.rightLabel });

    const bottom = card.createDiv({ cls: "bsb-slider-bottom" });
    const valueText = bottom.createSpan({ cls: "bsb-value-readout" });
    const noteInput = bottom.createEl("input", {
      type: "text",
      cls: "bsb-note-input",
      attr: { placeholder: "总额度备注（可选）" },
    });
    noteInput.value = totalSlider.note;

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
        modeBadge.setText("手动设定");
        modeBadge.addClass("is-manual");
        restoreAutoBtn.removeClass("is-hidden");
        ttlSelect.removeClass("is-hidden");
      } else {
        modeBadge.setText(
          summary.activeAgentCount > 0 ? `自动汇总 (${summary.activeAgentCount}个Agent)` : "自动汇总",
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

      gaugeHandle.setValue(ev.value);
      valueText.setText(ev.value === null ? "拖动可手动设定，或展开设分项" : ev.positionSummary);
    };

    const trackWrap = card.createDiv({ cls: "bsb-track-wrap" });
    card.insertBefore(trackWrap, labels);
    gaugeHandle = mountGaugeSlider(trackWrap, {
      kind: "bipolar",
      initialValue: totalSlider.value,
      ariaLabel: totalSlider.name,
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

  private renderGlobalSliderRow(
    container: HTMLElement,
    slider: SliderDef,
    deletable: boolean,
    onChangeSideEffect?: () => void,
  ): void {
    const card = container.createDiv({ cls: "bsb-slider-card" });

    const top = card.createDiv({ cls: "bsb-slider-top" });
    const titleWrap = top.createDiv({ cls: "bsb-slider-title-wrap" });
    titleWrap.createSpan({ cls: "bsb-slider-name", text: slider.name });
    if (slider.target) {
      titleWrap.createSpan({ cls: "bsb-target-badge", text: slider.target });
    }

    const metaWrap = top.createDiv({ cls: "bsb-slider-meta" });
    const statusBadge = metaWrap.createSpan({ cls: "bsb-ttl-badge" });

    const ttlSelect = metaWrap.createEl("select", { cls: "bsb-ttl-select", attr: { title: "有效期 (TTL)" } });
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

    const clearBtn = metaWrap.createEl("button", {
      cls: "bsb-icon-btn",
      text: "置空",
      attr: { title: "清除当前值（回到未设置）" },
    });

    if (deletable) {
      const delBtn = metaWrap.createEl("button", {
        cls: "bsb-icon-btn bsb-danger-text",
        text: "×",
        attr: { title: "删除此滑块" },
      });
      delBtn.addEventListener("click", () => {
        const idx = this.plugin.data.sliders.findIndex((x) => x.id === slider.id);
        if (idx >= 0) {
          this.plugin.data.sliders.splice(idx, 1);
          this.plugin.scheduleSaveAndSync();
          this.renderActiveTabBody();
        }
      });
    }

    const trackWrap = card.createDiv({ cls: "bsb-track-wrap" });
    let gaugeHandle!: ReturnType<typeof mountGaugeSlider>;

    const labels = card.createDiv({ cls: "bsb-axis-labels" });
    labels.createSpan({ cls: "bsb-axis-left", text: slider.leftLabel });
    if (slider.kind === "bipolar") {
      labels.createSpan({ cls: "bsb-axis-center", text: slider.centerLabel ?? "无" });
    }
    labels.createSpan({ cls: "bsb-axis-right", text: slider.rightLabel });

    const bottom = card.createDiv({ cls: "bsb-slider-bottom" });
    const valueText = bottom.createSpan({ cls: "bsb-value-readout" });
    const noteInput = bottom.createEl("input", {
      type: "text",
      cls: "bsb-note-input",
      attr: { placeholder: "可选短备注（如：月末快清零）" },
    });
    noteInput.value = slider.note;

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

      valueText.setText(slider.value === null ? "拖动或点击轨道记录" : describeSliderPosition(slider));
      clearBtn.disabled = slider.value === null;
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

    gaugeHandle = mountGaugeSlider(trackWrap, {
      kind: slider.kind,
      initialValue: slider.value,
      ariaLabel: slider.target ? `${slider.name} ${slider.target}` : slider.name,
      onInput: (val) => {
        slider.value = val;
        slider.updatedAt = formatLocalIso(new Date());
        updateRowInPlace();
        onChangeSideEffect?.();
        this.plugin.scheduleSaveAndSync();
      },
      onCommit: () => {
        recordHistoryDebounced();
      },
    });

    this.sliderRowUpdaterMap.set(slider.id, updateRowInPlace);
    updateRowInPlace();

    ttlSelect.addEventListener("change", () => {
      slider.ttlHours = Number(ttlSelect.value) || 24;
      updateRowInPlace();
      onChangeSideEffect?.();
      this.plugin.scheduleSaveAndSync();
    });

    noteInput.addEventListener("input", () => {
      slider.note = noteInput.value;
      if (slider.value === null && slider.note.trim().length > 0) {
        slider.value = 0;
        slider.updatedAt = formatLocalIso(new Date());
        gaugeHandle.setValue(0);
      } else if (slider.value !== null) {
        slider.updatedAt = formatLocalIso(new Date());
      }
      updateRowInPlace();
      onChangeSideEffect?.();
      this.plugin.scheduleSaveAndSync();
    });

    clearBtn.addEventListener("click", () => {
      slider.value = null;
      slider.updatedAt = null;
      slider.note = "";
      noteInput.value = "";
      gaugeHandle.setValue(null);
      updateRowInPlace();
      onChangeSideEffect?.();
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

    // Top selector bar
    const topBar = wrap.createDiv({ cls: "bsb-task-topbar" });
    const selectorGroup = topBar.createDiv({ cls: "bsb-tool-group" });
    selectorGroup.createSpan({ cls: "bsb-subbar-hint", text: "当前任务：" });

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
    const newTaskBtn = selectorGroup.createEl("button", { cls: "bsb-btn-sm", text: "+ 新建任务" });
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

    const pickTodoBtn = selectorGroup.createEl("button", {
      cls: "bsb-btn-sm",
      text: "+ 从待办选任务",
    });
    pickTodoBtn.addEventListener("click", () => {
      void this.pickTodoAsTask();
    });

    const pickBoardBtn = selectorGroup.createEl("button", {
      cls: "bsb-btn-sm bsb-jump-btn",
      text: "+ 从分类板引入",
      attr: { title: "从「脑草稿 · 杂物分类板」导入卡片并按所在区域自动预设滑块" },
    });
    pickBoardBtn.addEventListener("click", () => {
      void this.pickFromSortingBoard();
    });

    const rightBtns = topBar.createDiv({ cls: "bsb-tool-group" });
    const resetBtn = rightBtns.createEl("button", { cls: "bsb-btn-sm", text: "重置滑块" });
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
      cls: "bsb-btn-sm bsb-danger-text",
      text: "删除此任务",
    });
    delTaskBtn.disabled = this.plugin.data.taskPanels.length <= 1;
    delTaskBtn.addEventListener("click", () => {
      if (this.plugin.data.taskPanels.length <= 1) return;
      this.plugin.data.taskPanels = this.plugin.data.taskPanels.filter((p) => p.id !== task.id);
      this.plugin.data.activeTaskId = this.plugin.data.taskPanels[0].id;
      this.plugin.scheduleSaveOnly();
      this.renderActiveTabBody();
    });

    // Two-column grid: Sliders (left) + Live Compiled Snapshot (right)
    const grid = wrap.createDiv({ cls: "bsb-task-grid" });
    const leftCol = grid.createDiv({ cls: "bsb-task-left" });
    const rightCol = grid.createDiv({ cls: "bsb-task-right" });

    // Optional Task Context inputs
    const ctxCard = leftCol.createDiv({ cls: "bsb-context-card" });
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

    // Task Sliders
    const slidersSec = leftCol.createDiv({ cls: "bsb-section" });
    const slidersHead = slidersSec.createDiv({ cls: "bsb-section-head" });
    slidersHead.createEl("h3", { text: "针对此任务的状态滑块" });
    const addTaskSliderBtn = slidersHead.createEl("button", { cls: "bsb-btn-sm", text: "+ 添加任务滑块" });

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

    for (const slider of task.sliders) {
      this.renderTaskSliderRow(slidersSec, task, slider, !builtInTaskIds.has(slider.id));
    }

    // Right Column: Live Compiled Snapshot Panel
    const snapCard = rightCol.createDiv({ cls: "bsb-snapshot-card" });
    const snapHead = snapCard.createDiv({ cls: "bsb-snapshot-head" });
    snapHead.createEl("h3", { text: "实时编译 · 任务状态快照" });

    const toggleLabel = snapHead.createEl("label", { cls: "bsb-checkbox-label" });
    const includeCb = toggleLabel.createEl("input", { type: "checkbox" });
    includeCb.checked = task.includeGlobalContext;
    toggleLabel.createSpan({ text: "附带当前有效全局状态" });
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
      cls: "bsb-btn bsb-btn-primary",
      text: "📋 一键复制快照（粘贴给 Agent）",
    });
    copyBtn.addEventListener("click", async () => {
      const text = renderTaskSnapshotMarkdown(task, this.plugin.data, new Date());
      try {
        await navigator.clipboard.writeText(text);
        new Notice("已复制任务状态快照，可直接粘贴给 Agent");
      } catch {
        new Notice("复制失败，请手动选中上方快照复制");
      }
    });

    const saveTaskBtn = snapActions.createEl("button", {
      cls: "bsb-btn",
      text: "📌 保存到个人记录",
    });
    saveTaskBtn.addEventListener("click", async () => {
      saveTaskBtn.disabled = true;
      try {
        await this.plugin.saveTaskRecordNow(task);
      } finally {
        saveTaskBtn.disabled = false;
      }
    });
  }

  private renderTaskSliderRow(
    container: HTMLElement,
    task: TaskStatePanel,
    slider: SliderDef,
    deletable: boolean,
  ): void {
    const card = container.createDiv({ cls: "bsb-slider-card" });

    const top = card.createDiv({ cls: "bsb-slider-top" });
    top.createDiv({ cls: "bsb-slider-title-wrap" }).createSpan({
      cls: "bsb-slider-name",
      text: slider.name,
    });

    const metaWrap = top.createDiv({ cls: "bsb-slider-meta" });
    const clearBtn = metaWrap.createEl("button", {
      cls: "bsb-icon-btn",
      text: "置空",
    });

    if (deletable) {
      const delBtn = metaWrap.createEl("button", {
        cls: "bsb-icon-btn bsb-danger-text",
        text: "×",
      });
      delBtn.addEventListener("click", () => {
        task.sliders = task.sliders.filter((x) => x.id !== slider.id);
        task.updatedAt = formatLocalIso(new Date());
        this.plugin.scheduleSaveOnly();
        this.renderActiveTabBody();
      });
    }

    const trackWrap = card.createDiv({ cls: "bsb-track-wrap" });
    let gaugeHandle!: ReturnType<typeof mountGaugeSlider>;

    const labels = card.createDiv({ cls: "bsb-axis-labels" });
    labels.createSpan({ cls: "bsb-axis-left", text: slider.leftLabel });
    if (slider.kind === "bipolar") {
      labels.createSpan({ cls: "bsb-axis-center", text: slider.centerLabel ?? "平衡" });
    }
    labels.createSpan({ cls: "bsb-axis-right", text: slider.rightLabel });

    const bottom = card.createDiv({ cls: "bsb-slider-bottom" });
    const valueText = bottom.createSpan({ cls: "bsb-value-readout" });
    const noteInput = bottom.createEl("input", {
      type: "text",
      cls: "bsb-note-input",
      attr: { placeholder: "可选补充说明…" },
    });
    noteInput.value = slider.note;

    const updateRow = () => {
      const isUnset = slider.value === null;
      card.toggleClass("is-unset", isUnset);
      card.toggleClass("is-active", !isUnset);
      valueText.setText(isUnset ? "拖动或点击轨道记录" : describeSliderPosition(slider));
      clearBtn.disabled = isUnset;
    };

    gaugeHandle = mountGaugeSlider(trackWrap, {
      kind: slider.kind,
      initialValue: slider.value,
      ariaLabel: slider.name,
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

    updateRow();

    noteInput.addEventListener("input", () => {
      const now = formatLocalIso(new Date());
      slider.note = noteInput.value;
      if (slider.value === null && slider.note.trim().length > 0) {
        slider.value = 0;
        slider.updatedAt = now;
        gaugeHandle.setValue(0);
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
      gaugeHandle.setValue(null);
      task.updatedAt = formatLocalIso(new Date());
      updateRow();
      this.refreshTaskSnapshotPreview();
      this.plugin.scheduleSaveOnly();
    });
  }
}
