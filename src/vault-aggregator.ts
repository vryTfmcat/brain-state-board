import { TFile, TFolder, normalizePath, type App } from "obsidian";
import {
  formatLocalIso,
  formatSliderSnapshotJsonl,
  formatSliderSnapshotMarkdown,
  formatTaskSnapshotArchiveMarkdown,
} from "./state-compiler.ts";
import type {
  PersonalStateDb,
  PluginData,
  PluginSettings,
  RawDiaryInput,
  RawTodoInput,
  TaskStatePanel,
} from "./types.ts";

function formatDateYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDateYm(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

/**
 * Reads only the last N days of daily notes by exact path — never scans the full vault.
 */
export async function collectRecentDiaries(
  app: App,
  settings: PluginSettings,
  now: Date = new Date(),
): Promise<RawDiaryInput[]> {
  const results: RawDiaryInput[] = [];
  if (!settings.diaryFolder) return [];
  const base = normalizePath(settings.diaryFolder);
  const days = Math.max(1, Math.min(14, settings.diaryDays));

  for (let offset = 0; offset < days; offset++) {
    const dt = new Date(now);
    dt.setDate(now.getDate() - offset);
    const ymd = formatDateYmd(dt);
    const [yyyy, mm] = ymd.split("-");
    const candidatePath = normalizePath(`${base}/${yyyy}/${yyyy}-${mm}/${ymd}.md`);
    const file = app.vault.getAbstractFileByPath(candidatePath);
    if (file instanceof TFile) {
      const content = await app.vault.cachedRead(file);
      results.push({
        date: ymd,
        path: file.path,
        mtime: formatLocalIso(new Date(file.stat.mtime)),
        content,
      });
    }
  }

  return results;
}

/**
 * Reads only targeted active todo subfolders — avoids scanning archives or the whole vault.
 */
export async function collectRecentTodos(
  app: App,
  settings: PluginSettings,
): Promise<RawTodoInput[]> {
  if (!settings.todoFolder) return [];
  const base = normalizePath(settings.todoFolder);
  const targets: Array<{ folderLabel: string; dirPath: string }> = [
    { folderLabel: "待办列表", dirPath: normalizePath(`${base}/缓存工作台/待办列表`) },
    { folderLabel: "缓存列表", dirPath: normalizePath(`${base}/缓存工作台/缓存列表`) },
    { folderLabel: "收集箱", dirPath: normalizePath(`${base}/缓存工作台/收集箱`) },
  ];

  if (settings.includeAgentSurplusPool) {
    targets.push({
      folderLabel: "Agent余量任务",
      dirPath: normalizePath(`${base}/任务存储器/Agent余量任务`),
    });
  }

  const candidateFiles: Array<{ folderLabel: string; file: TFile }> = [];
  for (const target of targets) {
    const folder = app.vault.getAbstractFileByPath(target.dirPath);
    if (!(folder instanceof TFolder)) continue;

    for (const child of folder.children) {
      if (child instanceof TFile && child.extension === "md" && child.name !== "_任务池.md") {
        candidateFiles.push({ folderLabel: target.folderLabel, file: child });
      }
    }
  }

  candidateFiles.sort((a, b) => b.file.stat.mtime - a.file.stat.mtime);
  const capped = candidateFiles.slice(0, Math.max(5, settings.maxTodos * 2));

  const results: RawTodoInput[] = [];
  for (const item of capped) {
    const content = await app.vault.cachedRead(item.file);
    results.push({
      folder: item.folderLabel,
      path: item.file.path,
      mtime: formatLocalIso(new Date(item.file.stat.mtime)),
      content,
    });
  }

  return results;
}

async function ensureFolderRecursive(app: App, folderPath: string): Promise<void> {
  const normalized = normalizePath(folderPath);
  const parts = normalized.split("/").filter(Boolean);
  let current = "";
  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    const existing = app.vault.getAbstractFileByPath(current);
    if (!existing) {
      await app.vault.createFolder(current);
    }
  }
}

async function writeTextFile(app: App, filePath: string, content: string): Promise<void> {
  const normalized = normalizePath(filePath);
  const existing = app.vault.getAbstractFileByPath(normalized);
  if (existing instanceof TFile) {
    const current = await app.vault.cachedRead(existing);
    if (current !== content) {
      await app.vault.modify(existing, content);
    }
    return;
  }
  await app.vault.create(normalized, content);
}

async function appendTextFile(
  app: App,
  filePath: string,
  headerIfMissing: string,
  entry: string,
): Promise<void> {
  const normalized = normalizePath(filePath);
  const existing = app.vault.getAbstractFileByPath(normalized);
  if (existing instanceof TFile) {
    await app.vault.process(existing, (prev) => {
      const trimmedPrev = prev.trimEnd();
      return trimmedPrev ? `${trimmedPrev}\n\n${entry.trimStart()}` : `${headerIfMissing}${entry}`;
    });
    return;
  }
  await app.vault.create(normalized, `${headerIfMissing}${entry}`);
}

export async function writeStateFiles(
  app: App,
  stateDir: string,
  db: PersonalStateDb,
  markdown: string,
): Promise<{ jsonPath: string; mdPath: string }> {
  const dir = normalizePath(stateDir);
  await ensureFolderRecursive(app, dir);

  const jsonPath = normalizePath(`${dir}/当前状态.json`);
  const mdPath = normalizePath(`${dir}/当前状态.md`);

  for (const [path, generated] of [
    [jsonPath, (text: string) => {
      try {
        const data = JSON.parse(text);
        return typeof data?.schemaVersion === "number" && Boolean(data?.summaryCounts);
      } catch {
        return false;
      }
    }],
    [mdPath, (text: string) => text.startsWith("---\ntype: agent-state-db\nautoGenerated: true\n")],
  ] as const) {
    const existing = app.vault.getAbstractFileByPath(path);
    if (existing && (!(existing instanceof TFile) || !generated(await app.vault.cachedRead(existing)))) {
      throw new Error(`已有同名文件：${path}`);
    }
  }

  await writeTextFile(app, jsonPath, JSON.stringify(db, null, 2) + "\n");
  await writeTextFile(app, mdPath, markdown);

  return { jsonPath, mdPath };
}

/**
 * Appends a timestamped slider snapshot (Markdown + JSONL) into the configured log folder.
 */
export async function saveSliderSnapshot(
  app: App,
  sliderRecordDir: string,
  data: PluginData,
  now: Date = new Date(),
): Promise<{ mdPath: string; jsonlPath: string }> {
  const dir = normalizePath(sliderRecordDir);
  await ensureFolderRecursive(app, dir);

  const ym = formatDateYm(now);
  const mdPath = normalizePath(`${dir}/${ym}-脑状态滑块记录.md`);
  const jsonlPath = normalizePath(`${dir}/${ym}-脑状态滑块原始记录.jsonl`);

  const mdHeader = [
    "---",
    "type: brain-slider-records",
    `month: "${ym}"`,
    "---",
    "",
    `# ${ym} 脑状态滑块记录`,
    "",
  ].join("\n");
  const mdEntry = formatSliderSnapshotMarkdown(data, now);
  await appendTextFile(app, mdPath, mdHeader, mdEntry);

  const jsonlLine = formatSliderSnapshotJsonl(data, now) + "\n";
  const existingJsonl = app.vault.getAbstractFileByPath(jsonlPath);
  if (existingJsonl instanceof TFile) {
    await app.vault.process(existingJsonl, (prev) => `${prev}${jsonlLine}`);
  } else {
    await app.vault.create(jsonlPath, jsonlLine);
  }

  return { mdPath, jsonlPath };
}

/**
 * Appends a timestamped task snapshot into the configured log folder.
 */
export async function saveTaskSnapshotRecord(
  app: App,
  sliderRecordDir: string,
  task: TaskStatePanel,
  data: PluginData,
  now: Date = new Date(),
): Promise<{ mdPath: string }> {
  const dir = normalizePath(sliderRecordDir);
  await ensureFolderRecursive(app, dir);

  const ym = formatDateYm(now);
  const mdPath = normalizePath(`${dir}/${ym}-脑状态滑块记录.md`);
  const mdHeader = [
    "---",
    "type: brain-slider-records",
    `month: "${ym}"`,
    "---",
    "",
    `# ${ym} 脑状态滑块记录`,
    "",
  ].join("\n");
  const entry = formatTaskSnapshotArchiveMarkdown(task, data, now);
  await appendTextFile(app, mdPath, mdHeader, entry);
  return { mdPath };
}
