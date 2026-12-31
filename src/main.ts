import { Notice, Plugin, normalizePath, type TAbstractFile } from "obsidian";
import { mergePluginData } from "./defaults.ts";
import { StorageSetupModal, BrainStateSettingTab } from "./settings.ts";
import { compileStateDb, renderStateMarkdown } from "./state-compiler.ts";
import type { PluginData, TaskStatePanel } from "./types.ts";
import {
  collectRecentDiaries,
  collectRecentTodos,
  saveSliderSnapshot,
  saveTaskSnapshotRecord,
  writeStateFiles,
} from "./vault-aggregator.ts";
import { BRAIN_STATE_VIEW_TYPE, BrainStateView } from "./view.ts";

export interface SyncSummary {
  timeText: string;
  activeSliders: number;
  diaries: number;
  todos: number;
}

export default class BrainStatePlugin extends Plugin {
  private showedStorageSetup = false;
  data!: PluginData;
  lastSyncSummary: SyncSummary | null = null;

  private saveSyncTimer: number | null = null;
  private vaultChangeTimer: number | null = null;
  private syncing = false;
  private pendingSync = false;

  async onload(): Promise<void> {
    const raw = await this.loadData();
    this.data = mergePluginData(raw);

    this.registerView(BRAIN_STATE_VIEW_TYPE, (leaf) => new BrainStateView(leaf, this));
    this.addSettingTab(new BrainStateSettingTab(this.app, this));

    this.addRibbonIcon("sliders-horizontal", "打开脑脑仪表盘", () => {
      void this.activateView();
    });

    this.addCommand({
      id: "open",
      name: "打开脑脑仪表盘",
      callback: () => {
        void this.activateView("global");
      },
    });

    this.addCommand({
      id: "open-brain-task-panel",
      name: "打开单任务状态面板",
      callback: () => {
        void this.activateView("task");
      },
    });

    this.addCommand({
      id: "sync-brain-state-db",
      name: "立即刷新个人状态库",
      callback: async () => {
        if (!this.data.settings.storageConfigured) {
          this.openStorageSetup();
          return;
        }
        await this.syncStateDb(true);
      },
    });

    this.addCommand({
      id: "save-brain-sliders-snapshot",
      name: "保存当前滑块时间戳记录",
      callback: async () => {
        await this.saveSlidersNow();
      },
    });

    const onVaultChange = (file: TAbstractFile) => {
      if (this.shouldWatchPath(file.path)) {
        this.scheduleVaultSync();
      }
    };
    this.registerEvent(this.app.vault.on("modify", onVaultChange));
    this.registerEvent(this.app.vault.on("create", onVaultChange));
    this.registerEvent(this.app.vault.on("delete", onVaultChange));
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (this.shouldWatchPath(file.path) || this.shouldWatchPath(oldPath)) {
          this.scheduleVaultSync();
        }
      }),
    );

    this.registerInterval(
      window.setInterval(() => {
        for (const leaf of this.app.workspace.getLeavesOfType(BRAIN_STATE_VIEW_TYPE)) {
          if (leaf.view instanceof BrainStateView) {
            leaf.view.refreshSliderBadges();
          }
        }
        void this.syncStateDb(false);
      }, 15 * 60 * 1000),
    );

    this.app.workspace.onLayoutReady(() => {
      void this.syncStateDb(false);
    });
  }

  onunload(): void {
    if (this.saveSyncTimer !== null) {
      window.clearTimeout(this.saveSyncTimer);
      this.saveSyncTimer = null;
    }
    if (this.vaultChangeTimer !== null) {
      window.clearTimeout(this.vaultChangeTimer);
      this.vaultChangeTimer = null;
    }
  }

  private isUnderDir(filePath: string, dirPath: string): boolean {
    if (!dirPath) return false;
    const normFile = normalizePath(filePath);
    const normDir = normalizePath(dirPath);
    return normFile === normDir || normFile.startsWith(`${normDir}/`);
  }

  private shouldWatchPath(filePath: string): boolean {
    const normalized = normalizePath(filePath);
    if (
      this.isUnderDir(normalized, this.data.settings.stateDir) ||
      this.isUnderDir(normalized, this.data.settings.sliderRecordDir)
    ) {
      return false;
    }
    if (normalized.includes("/归档/")) {
      return false;
    }
    return (
      this.isUnderDir(normalized, this.data.settings.diaryFolder) ||
      this.isUnderDir(normalized, this.data.settings.todoFolder)
    );
  }

  public openStorageSetup(onSaved?: () => void): void {
    const settings = this.data.settings;
    new StorageSetupModal(this.app, settings.stateDir, async (folder) => {
      settings.stateDir = folder;
      settings.sliderRecordDir = folder;
      settings.storageConfigured = true;
      await this.saveDataOnly();
      onSaved?.();
      await this.syncStateDb(true);
    }).open();
  }

  public async activateView(tab?: "global" | "task"): Promise<void> {
    if (!this.data.settings.storageConfigured && !this.showedStorageSetup) {
      this.showedStorageSetup = true;
      this.openStorageSetup();
    }
    if (tab) {
      this.data.activeTab = tab;
    }
    const existing = this.app.workspace.getLeavesOfType(BRAIN_STATE_VIEW_TYPE);
    if (existing.length > 0) {
      const leaf = existing[0];
      if (tab && leaf.view instanceof BrainStateView) {
        leaf.view.switchTab(tab);
      }
      this.app.workspace.revealLeaf(leaf);
      return;
    }
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.setViewState({ type: BRAIN_STATE_VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  public async saveDataOnly(): Promise<void> {
    await this.saveData(this.data);
  }

  public refreshViewsTheme(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(BRAIN_STATE_VIEW_TYPE)) {
      if (leaf.view instanceof BrainStateView) {
        leaf.view.applyThemeMode();
      }
    }
  }

  public scheduleSaveOnly(): void {
    if (this.saveSyncTimer !== null) {
      window.clearTimeout(this.saveSyncTimer);
    }
    this.saveSyncTimer = window.setTimeout(() => {
      this.saveSyncTimer = null;
      void this.saveData(this.data);
    }, 450);
  }

  public scheduleSaveAndSync(): void {
    if (this.saveSyncTimer !== null) {
      window.clearTimeout(this.saveSyncTimer);
    }
    this.saveSyncTimer = window.setTimeout(() => {
      this.saveSyncTimer = null;
      void this.saveAndSync();
    }, 500);
  }

  private scheduleVaultSync(): void {
    if (this.vaultChangeTimer !== null) {
      window.clearTimeout(this.vaultChangeTimer);
    }
    this.vaultChangeTimer = window.setTimeout(() => {
      this.vaultChangeTimer = null;
      void this.syncStateDb(false);
    }, 1500);
  }

  public async saveAndSync(): Promise<void> {
    await this.saveData(this.data);
    await this.syncStateDb(false);
  }

  public async saveSlidersNow(): Promise<{ mdPath: string; jsonlPath: string }> {
    this.data.settings.storageConfigured = true;
    await this.saveData(this.data);
    const res = await saveSliderSnapshot(this.app, this.data.settings.sliderRecordDir, this.data, new Date());
    new Notice(`已时间戳保存全局滑块记录：${res.mdPath}`);
    return res;
  }

  public async saveTaskRecordNow(task: TaskStatePanel): Promise<{ mdPath: string }> {
    this.data.settings.storageConfigured = true;
    await this.saveData(this.data);
    const res = await saveTaskSnapshotRecord(
      this.app,
      this.data.settings.sliderRecordDir,
      task,
      this.data,
      new Date(),
    );
    new Notice(`已保存任务状态记录：${res.mdPath}`);
    return res;
  }

  public async syncStateDb(showErrorNotice: boolean): Promise<void> {
    if (!this.data.settings.storageConfigured) return;
    if (this.syncing) {
      this.pendingSync = true;
      return;
    }
    this.syncing = true;
    try {
      const now = new Date();
      const [diaries, todos] = await Promise.all([
        collectRecentDiaries(this.app, this.data.settings, now),
        collectRecentTodos(this.app, this.data.settings),
      ]);
      const db = compileStateDb(this.data, diaries, todos, now);
      const md = renderStateMarkdown(db);
      await writeStateFiles(this.app, this.data.settings.stateDir, db, md);

      const hh = String(now.getHours()).padStart(2, "0");
      const mm = String(now.getMinutes()).padStart(2, "0");
      this.lastSyncSummary = {
        timeText: `${hh}:${mm}`,
        activeSliders: db.summaryCounts.activeSliders,
        diaries: db.summaryCounts.diaries,
        todos: db.summaryCounts.todos,
      };
      for (const leaf of this.app.workspace.getLeavesOfType(BRAIN_STATE_VIEW_TYPE)) {
        if (leaf.view instanceof BrainStateView) {
          leaf.view.refreshStatusSummary();
          leaf.view.refreshTaskSnapshotPreview();
        }
      }
    } catch (err) {
      console.error("[brain-state-board] Failed to sync state DB:", err);
      if (showErrorNotice) {
        new Notice(`同步个人状态库失败：${err instanceof Error ? err.message : String(err)}`);
      }
    } finally {
      this.syncing = false;
      if (this.pendingSync) {
        this.pendingSync = false;
        void this.syncStateDb(false);
      }
    }
  }
}
