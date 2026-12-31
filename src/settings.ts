import { Modal, Notice, PluginSettingTab, Setting, TFolder, normalizePath, type App } from "obsidian";
import type BrainStatePlugin from "./main.ts";
import { DEFAULT_SETTINGS } from "./defaults.ts";

export class BrainStateSettingTab extends PluginSettingTab {
  plugin: BrainStatePlugin;

  constructor(app: App, plugin: BrainStatePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl).setName("脑脑仪表盘 · 设置").setHeading();

    new Setting(containerEl)
      .setName("仪表盘皮肤")
      .setDesc("默认跟随 Obsidian 浅/深色主题，也可切换为手绘暖纸（Peach Soda）质感")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("obsidian", "跟随 Obsidian 主题（默认）")
          .addOption("sketchbook", "手绘暖纸（Peach Soda）")
          .setValue(this.plugin.data.settings.themeMode ?? "obsidian")
          .onChange(async (val) => {
            this.plugin.data.settings.themeMode = val === "sketchbook" ? "sketchbook" : "obsidian";
            await this.plugin.saveDataOnly();
            this.plugin.refreshViewsTheme();
          }),
      );

    new Setting(containerEl)
      .setName("统一保存目录")
      .setDesc(this.plugin.data.settings.stateDir === this.plugin.data.settings.sliderRecordDir
        ? this.plugin.data.settings.stateDir
        : "当前状态与日志使用不同目录。选择一个目录以合并后续输出。")
      .addButton((button) => button.setButtonText("选择目录").onClick(() => {
        this.plugin.openStorageSetup(() => this.display());
      }));

    const advanced = containerEl.createEl("details");
    advanced.createEl("summary", { text: "单独设置当前状态与日志目录" });

    const settings = this.plugin.data.settings;
    for (const [key, label] of [
      ["stateDir", "当前状态目录"],
      ["sliderRecordDir", "日志目录"],
    ] as const) {
      new Setting(advanced)
        .setName(label)
        .setDesc(settings[key])
        .addButton((button) => button.setButtonText("选择目录").onClick(() => {
          new StorageSetupModal(this.app, settings[key], async (folder) => {
            settings[key] = folder;
            settings.storageConfigured = true;
            await this.plugin.saveAndSync();
            this.display();
          }).open();
        }));
    }

    new Setting(containerEl).setName("近况聚合范围").setHeading();

    new Setting(containerEl)
      .setName("每日日记目录")
      .setDesc("按 YYYY/YYYY-MM/YYYY-MM-DD.md 路径直接读取最近几天日记")
      .addText((text) =>
        text
          .setPlaceholder("40_个人资料/日记/每日")
          .setValue(this.plugin.data.settings.diaryFolder)
          .onChange(async (val) => {
            this.plugin.data.settings.diaryFolder = val.trim();
            await this.plugin.saveAndSync();
          }),
      );

    new Setting(containerEl)
      .setName("读取最近日记天数")
      .setDesc("聚合近几天日记进状态库（默认 3 天）")
      .addSlider((slider) =>
        slider
          .setLimits(1, 7, 1)
          .setValue(this.plugin.data.settings.diaryDays)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.data.settings.diaryDays = val;
            await this.plugin.saveAndSync();
          }),
      );

    new Setting(containerEl)
      .setName("待办根目录")
      .setDesc("只读取缓存工作台活跃待办目录（不扫描归档或全库）")
      .addText((text) =>
        text
          .setPlaceholder("00_Inbox/待办")
          .setValue(this.plugin.data.settings.todoFolder)
          .onChange(async (val) => {
            this.plugin.data.settings.todoFolder = val.trim();
            await this.plugin.saveAndSync();
          }),
      );

    new Setting(containerEl)
      .setName("包含「Agent余量任务」池")
      .setDesc("聚合适合在额度有余量时推进的 Agent 任务")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.data.settings.includeAgentSurplusPool)
          .onChange(async (val) => {
            this.plugin.data.settings.includeAgentSurplusPool = val;
            await this.plugin.saveAndSync();
          }),
      );

    new Setting(containerEl)
      .setName("近期待办条数上限")
      .setDesc("写入状态库的最近修改未完成待办上限（默认 20 条）")
      .addSlider((slider) =>
        slider
          .setLimits(5, 40, 5)
          .setValue(this.plugin.data.settings.maxTodos)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.data.settings.maxTodos = val;
            await this.plugin.saveAndSync();
          }),
      );

    new Setting(containerEl)
      .setName("刚过期滑块保留天数")
      .setDesc("滑块超过 TTL 后，在“近期刚过期状态”保留作为参考的天数（默认 7 天）")
      .addSlider((slider) =>
        slider
          .setLimits(1, 14, 1)
          .setValue(this.plugin.data.settings.recentExpiredDays)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.data.settings.recentExpiredDays = val;
            await this.plugin.saveAndSync();
          }),
      );
  }
}

export class StorageSetupModal extends Modal {
  constructor(app: App, private folder: string, private onSave: (path: string) => Promise<void>) {
    super(app);
  }

  onClose(): void {
    this.contentEl.empty();
  }

  onOpen(): void {
    this.setTitle("保存位置");
    this.contentEl.createEl("p", { text: "当前状态、月度日志和任务快照会保存在同一个文件夹。填写库内路径，目录会在写入时自动创建。" });
    new Setting(this.contentEl)
      .setName("文件夹")
      .addText((text) => text.setValue(this.folder).onChange((value) => {
        this.folder = value;
      }));

    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText("使用默认目录").onClick((event) => this.saveFolder(DEFAULT_SETTINGS.stateDir, event)))
      .addButton((button) => button.setButtonText("保存设置").setCta().onClick((event) => this.saveFolder(this.folder, event)));
  }

  private async saveFolder(folder: string, event: MouseEvent): Promise<void> {
    const input = folder.trim();
    const parts = input.split(/[\\/]/);
    if (!parts[0] || parts.some((part) => part.startsWith(".") || /[:*?"<>|]/.test(part))) {
      new Notice("请输入普通的库内文件夹路径。");
      return;
    }
    const path = normalizePath(input);
    let parent = "";
    for (const segment of path.split("/")) {
      parent = parent ? parent + "/" + segment : segment;
      const existing = this.app.vault.getAbstractFileByPath(parent);
      if (existing && !(existing instanceof TFolder)) {
        new Notice("路径中已有同名文件，请选择其他目录。");
        return;
      }
    }

    const button = event.currentTarget;
    if (button instanceof HTMLButtonElement) button.disabled = true;
    try {
      await this.onSave(path);
      this.close();
    } catch (error) {
      new Notice("保存设置失败：" + String(error));
      if (button instanceof HTMLButtonElement) button.disabled = false;
    }
  }
}
