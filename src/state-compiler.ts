import type {
  EvaluatedSlider,
  ParsedDiarySummary,
  ParsedTodoSummary,
  PersonalStateDb,
  PluginData,
  QuotaSummaryResult,
  RawDiaryInput,
  RawTodoInput,
  SliderDef,
  TaskStatePanel,
} from "./types.ts";

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

/**
 * Formats a Date as an ISO-8601 timestamp in the local timezone (e.g. 2026-12-09T14:05:00+08:00).
 */
export function formatLocalIso(date: Date): string {
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());

  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const offsetHours = pad(offsetMin / 60);
  const offsetRemMin = pad(offsetMin % 60);

  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}${sign}${offsetHours}:${offsetRemMin}`;
}

export function formatRemainingDuration(remainingMinutes: number): string {
  if (remainingMinutes <= 0) return "已过期";
  if (remainingMinutes < 60) return `剩余 ${remainingMinutes}m`;
  const hours = Math.round(remainingMinutes / 60);
  if (hours < 48) return `剩余 ${hours}h`;
  const days = Math.round((remainingMinutes / 60 / 24) * 10) / 10;
  return `剩余 ${days}d`;
}

export function describeSliderPosition(
  slider: Pick<SliderDef, "value" | "kind" | "leftLabel" | "centerLabel" | "rightLabel">,
): string {
  if (slider.value === null) return "未设置";
  const v = slider.value;

  if (slider.kind === "bipolar") {
    if (Math.abs(v) <= 10) {
      const center = slider.centerLabel ?? "中立";
      const sign = v > 0 ? `+${v}` : String(v);
      return `${center}（${sign}）`;
    }
    if (v < 0) {
      const degree = v <= -60 ? "明显偏左" : "略偏左";
      return `${degree} ${v}（${slider.leftLabel}）`;
    }
    const degree = v >= 60 ? "明显偏右" : "略偏右";
    return `${degree} +${v}（${slider.rightLabel}）`;
  }

  // Unipolar 0..100
  if (v <= 20) return `较低 ${v}（${slider.leftLabel}）`;
  if (v >= 65) return `偏高 ${v}（${slider.rightLabel}）`;
  return `中等 ${v}（${slider.leftLabel} ↔ ${slider.rightLabel}）`;
}

/**
 * Evaluates a slider's TTL status and factual position description without inventing behavioral rules.
 */
export function evaluateSlider(
  slider: SliderDef,
  nowMs: number,
  recentExpiredDays: number,
): EvaluatedSlider {
  const base: Omit<EvaluatedSlider, "status" | "expiresAt" | "remainingMinutes"> = {
    id: slider.id,
    name: slider.name,
    category: slider.category,
    group: slider.group,
    kind: slider.kind,
    target: slider.target,
    value: slider.value,
    positionSummary: describeSliderPosition(slider),
    note: slider.note.trim(),
    ttlHours: slider.ttlHours,
    updatedAt: slider.updatedAt,
  };

  if (slider.value === null || !slider.updatedAt) {
    return {
      ...base,
      status: "unset",
      expiresAt: null,
      remainingMinutes: null,
    };
  }

  const updatedMs = Date.parse(slider.updatedAt);
  if (Number.isNaN(updatedMs)) {
    return {
      ...base,
      status: "unset",
      expiresAt: null,
      remainingMinutes: null,
    };
  }

  const expiresMs = updatedMs + slider.ttlHours * MS_PER_HOUR;
  const expiresAt = formatLocalIso(new Date(expiresMs));
  const diffMs = expiresMs - nowMs;

  if (diffMs > 0) {
    return {
      ...base,
      status: "active",
      expiresAt,
      remainingMinutes: Math.max(1, Math.ceil(diffMs / MS_PER_MINUTE)),
    };
  }

  const expiredForMs = nowMs - expiresMs;
  const status = expiredForMs <= recentExpiredDays * MS_PER_DAY ? "recent_expired" : "expired";
  return {
    ...base,
    status,
    expiresAt,
    remainingMinutes: 0,
  };
}

/**
 * Computes the summary total Agent quota anxiety either manually or from active per-Agent sliders.
 */
export function evaluateQuotaTotal(
  quotaSliders: SliderDef[],
  totalSlider: SliderDef,
  manualOverride: boolean,
  nowMs: number,
  recentExpiredDays: number,
): QuotaSummaryResult {
  const evaluatedAgents = quotaSliders.map((s) => evaluateSlider(s, nowMs, recentExpiredDays));
  const activeAgents = evaluatedAgents.filter((s) => s.status === "active" && s.value !== null);

  if (manualOverride) {
    return {
      mode: "manual",
      activeAgentCount: activeAgents.length,
      evaluated: evaluateSlider(totalSlider, nowMs, recentExpiredDays),
    };
  }

  if (activeAgents.length === 0) {
    return {
      mode: "auto",
      activeAgentCount: 0,
      evaluated: {
        id: totalSlider.id,
        name: totalSlider.name,
        category: "quota",
        kind: totalSlider.kind,
        value: null,
        positionSummary: "未设置（按分项自动汇总）",
        note: totalSlider.note.trim(),
        status: "unset",
        ttlHours: totalSlider.ttlHours,
        updatedAt: null,
        expiresAt: null,
        remainingMinutes: null,
      },
    };
  }

  const sum = activeAgents.reduce((acc, s) => acc + (s.value ?? 0), 0);
  const avg = Math.round(sum / activeAgents.length / 5) * 5;
  const minRemaining = activeAgents.reduce<number>(
    (min, s) => (s.remainingMinutes !== null && s.remainingMinutes < min ? s.remainingMinutes : min),
    activeAgents[0].remainingMinutes ?? 0,
  );
  const latestUpdated = activeAgents.reduce<string>(
    (latest, s) => (s.updatedAt && s.updatedAt > latest ? s.updatedAt : latest),
    activeAgents[0].updatedAt ?? "",
  );
  const earliestExpires = activeAgents.reduce<string>(
    (earliest, s) => (s.expiresAt && (!earliest || s.expiresAt < earliest) ? s.expiresAt : earliest),
    activeAgents[0].expiresAt ?? "",
  );

  const synthetic: SliderDef = { ...totalSlider, value: avg };
  return {
    mode: "auto",
    activeAgentCount: activeAgents.length,
    evaluated: {
      id: totalSlider.id,
      name: totalSlider.name,
      category: "quota",
      kind: totalSlider.kind,
      value: avg,
      positionSummary: describeSliderPosition(synthetic),
      note: totalSlider.note.trim(),
      status: "active",
      ttlHours: totalSlider.ttlHours,
      updatedAt: latestUpdated || null,
      expiresAt: earliestExpires || null,
      remainingMinutes: minRemaining,
    },
  };
}

export function splitFrontmatter(content: string): { frontmatter: string; body: string } {
  const normalized = content.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { frontmatter: "", body: normalized };
  }
  const endIdx = normalized.indexOf("\n---\n", 4);
  if (endIdx === -1) {
    if (normalized.endsWith("\n---")) {
      return { frontmatter: normalized.slice(4, -4), body: "" };
    }
    return { frontmatter: "", body: normalized };
  }
  return {
    frontmatter: normalized.slice(4, endIdx),
    body: normalized.slice(endIdx + 5),
  };
}

function getFrontmatterField(frontmatter: string, key: string): string | null {
  const match = frontmatter.match(new RegExp(`^${key}:\\s*(.+)$`, "m"));
  return match ? match[1].trim().replace(/^["']|["']$/g, "") : null;
}

function cleanSnippet(line: string, maxLen = 140): string {
  const cleaned = line
    .replace(/^>\s*(\[![^\]]+\]\s*)?/, "")
    .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen - 1) + "…";
}

export function parseDiaryMarkdown(raw: RawDiaryInput): ParsedDiarySummary {
  const { body } = splitFrontmatter(raw.content);
  const sleepStart = "<!-- mi-fitness-sleep:start -->";
  const sleepEnd = "<!-- mi-fitness-sleep:end -->";

  const sleepSummary: string[] = [];
  let outsideBody = body;

  const sIdx = body.indexOf(sleepStart);
  const eIdx = body.indexOf(sleepEnd);
  if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
    const sleepBlock = body.slice(sIdx + sleepStart.length, eIdx);
    outsideBody = (body.slice(0, sIdx) + "\n" + body.slice(eIdx + sleepEnd.length)).trim();
    for (const line of sleepBlock.split("\n")) {
      const trimmed = line.replace(/^>\s*/, "").trim();
      if (trimmed.startsWith("- 总睡眠：") || trimmed.startsWith("- 时段：")) {
        sleepSummary.push(trimmed.slice(2).trim());
      }
    }
  }

  const lines: string[] = [];
  let totalChars = 0;
  for (const rawLine of outsideBody.split("\n")) {
    const line = rawLine.trim();
    if (!line || line === "---" || /^#+\s*$/.test(line)) continue;
    const snippet = cleanSnippet(line, 120);
    if (!snippet) continue;
    if (lines.length >= 12 || totalChars + snippet.length > 600) break;
    lines.push(snippet);
    totalChars += snippet.length;
  }

  return {
    date: raw.date,
    path: raw.path,
    mtime: raw.mtime,
    sleepSummary,
    lines,
  };
}

export function parseTodoMarkdown(raw: RawTodoInput): ParsedTodoSummary | null {
  const filename = raw.path.split("/").pop() ?? raw.path;
  if (filename === "_任务池.md") return null;

  const { frontmatter, body } = splitFrontmatter(raw.content);
  const doneVal = getFrontmatterField(frontmatter, "done");
  if (doneVal && doneVal !== "null" && doneVal !== "false" && doneVal !== "~") {
    return null;
  }

  let title = filename.replace(/\.md$/i, "");
  let summary = "";
  const openItems: string[] = [];

  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("# ") && title === filename.replace(/\.md$/i, "")) {
      title = cleanSnippet(line.slice(2), 80);
      continue;
    }

    const taskMatch = line.match(/^-\s*\[\s\]\s+(.+)$/);
    if (taskMatch) {
      if (openItems.length < 3) {
        openItems.push(cleanSnippet(taskMatch[1], 100));
      }
      continue;
    }

    if (!summary && !line.startsWith("#") && !line.startsWith("- [") && !line.startsWith("```") && line !== "---") {
      if (line.startsWith("> [!")) {
        const afterBracket = line.replace(/^>\s*\[![^\]]+\]\s*/, "").trim();
        if (afterBracket) summary = cleanSnippet(afterBracket, 110);
      } else {
        summary = cleanSnippet(line, 110);
      }
    }
  }

  return {
    folder: raw.folder,
    title,
    path: raw.path,
    mtime: raw.mtime,
    summary,
    openItems,
  };
}

export function compileStateDb(
  data: PluginData,
  rawDiaries: RawDiaryInput[],
  rawTodos: RawTodoInput[],
  now: Date = new Date(),
): PersonalStateDb {
  const nowMs = now.getTime();
  const quotaSliders = data.sliders.filter((s) => s.category === "quota");
  const quotaSummary = evaluateQuotaTotal(
    quotaSliders,
    data.quotaGroup.totalSlider,
    data.quotaGroup.manualOverride,
    nowMs,
    data.settings.recentExpiredDays,
  );

  const evaluated = data.sliders.map((s) => evaluateSlider(s, nowMs, data.settings.recentExpiredDays));
  const activeSliders = evaluated.filter((s) => s.status === "active");
  const recentExpiredSliders = evaluated.filter((s) => s.status === "recent_expired");

  const recentDiaries = rawDiaries
    .map(parseDiaryMarkdown)
    .sort((a, b) => b.date.localeCompare(a.date));

  const recentTodos = rawTodos
    .map(parseTodoMarkdown)
    .filter((item): item is ParsedTodoSummary => item !== null)
    .sort((a, b) => b.mtime.localeCompare(a.mtime))
    .slice(0, data.settings.maxTodos);

  return {
    schemaVersion: 3,
    updatedAt: formatLocalIso(now),
    summaryCounts: {
      activeSliders: activeSliders.length + (quotaSummary.evaluated.status === "active" ? 1 : 0),
      recentExpiredSliders: recentExpiredSliders.length,
      diaries: recentDiaries.length,
      todos: recentTodos.length,
    },
    quotaSummary,
    activeSliders,
    recentExpiredSliders,
    recentDiaries,
    recentTodos,
  };
}

function formatSliderLabel(s: Pick<EvaluatedSlider, "name" | "target">): string {
  return s.target ? `${s.name} [${s.target}]` : s.name;
}

function shortDateTime(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(0, 16).replace("T", " ");
}

function fullDateTimeSec(iso: string): string {
  return iso.slice(0, 19).replace("T", " ");
}

export function renderStateMarkdown(db: PersonalStateDb): string {
  const lines: string[] = [
    "---",
    "type: agent-state-db",
    "autoGenerated: true",
    `updatedAt: "${db.updatedAt}"`,
    "---",
    "",
    `# 个人实时状态库（更新于 ${shortDateTime(db.updatedAt)}）`,
    "",
    "> 本文件由「脑脑仪表盘」插件自动聚合，仅供 Agent 按需直读近况（客观记录，不替代事实主档）。",
    "",
    "## 1. 当前有效状态滑块",
  ];

  const hasQuotaTotal = db.quotaSummary.evaluated.status === "active";
  if (hasQuotaTotal) {
    const q = db.quotaSummary.evaluated;
    const modeTag =
      db.quotaSummary.mode === "manual"
        ? "手动设定"
        : `自动汇总 ${db.quotaSummary.activeAgentCount} 个 Agent`;
    const ttl = q.remainingMinutes !== null ? formatRemainingDuration(q.remainingMinutes) : "";
    const notePart = q.note ? ` · 备注：${q.note}` : "";
    lines.push(`- **${q.name}**（${modeTag}）：${q.positionSummary}（${ttl}）${notePart}`);
  }

  if (db.activeSliders.length === 0 && !hasQuotaTotal) {
    lines.push("- （暂无有效期内滑块）");
  } else {
    for (const s of db.activeSliders) {
      const ttl = s.remainingMinutes !== null ? formatRemainingDuration(s.remainingMinutes) : "";
      const notePart = s.note ? ` · 备注：${s.note}` : "";
      lines.push(`- **${formatSliderLabel(s)}**：${s.positionSummary}（${ttl}）${notePart}`);
    }
  }

  if (db.recentExpiredSliders.length > 0) {
    lines.push("", "## 2. 近期刚过期状态（参考背景）");
    for (const s of db.recentExpiredSliders) {
      const notePart = s.note ? ` · 备注：${s.note}` : "";
      lines.push(`- ${formatSliderLabel(s)}：${s.positionSummary}（已过期，记录于 ${shortDateTime(s.updatedAt)}）${notePart}`);
    }
  }

  const nextIdx = db.recentExpiredSliders.length > 0 ? 3 : 2;
  lines.push("", `## ${nextIdx}. 近 ${db.recentDiaries.length} 天日记摘要`);
  if (db.recentDiaries.length === 0) {
    lines.push("- （近期无日记记录）");
  } else {
    for (const d of db.recentDiaries) {
      const sleepText = d.sleepSummary.length > 0 ? ` | 睡眠：${d.sleepSummary.join("，")}` : "";
      lines.push(`### ${d.date}${sleepText}`);
      if (d.lines.length === 0) {
        lines.push("- （无正文流水）");
      } else {
        for (const l of d.lines) {
          lines.push(`- ${l}`);
        }
      }
    }
  }

  lines.push("", `## ${nextIdx + 1}. 近期活跃待办（共 ${db.recentTodos.length} 条）`);
  if (db.recentTodos.length === 0) {
    lines.push("- （暂无活跃待办）");
  } else {
    const groups = new Map<string, ParsedTodoSummary[]>();
    for (const t of db.recentTodos) {
      const list = groups.get(t.folder) ?? [];
      list.push(t);
      groups.set(t.folder, list);
    }
    for (const [folder, items] of groups) {
      lines.push(`### ${folder}`);
      for (const item of items) {
        const sum = item.summary ? ` — ${item.summary}` : "";
        const tasks = item.openItems.length > 0 ? `（未勾：${item.openItems.join("；")}）` : "";
        lines.push(`- **${item.title}**${sum}${tasks}`);
      }
    }
  }

  return lines.join("\n") + "\n";
}

/**
 * Compiles a concise, copy-pasteable task status snapshot for an Agent conversation.
 */
export function renderTaskSnapshotMarkdown(
  task: TaskStatePanel,
  data: PluginData,
  now: Date = new Date(),
): string {
  const nowIso = formatLocalIso(now);
  const nowMs = now.getTime();
  const lines: string[] = [
    `## 当前任务状态快照：${task.title}（${shortDateTime(nowIso)}）`,
  ];

  const bg = task.background.trim();
  const exp = task.expectedOutput.trim();
  if (bg) lines.push(`- 当前背景 / 卡点：${bg}`);
  if (exp) lines.push(`- 本轮期望产出：${exp}`);

  const setTaskSliders = task.sliders.filter((s) => s.value !== null);
  if (setTaskSliders.length === 0) {
    lines.push("- 任务状态滑块：（暂未拖动任务滑块）");
  } else {
    for (const s of setTaskSliders) {
      const notePart = s.note.trim() ? ` · 备注：${s.note.trim()}` : "";
      lines.push(`- **${s.name}**：${describeSliderPosition(s)}${notePart}`);
    }
  }

  if (task.includeGlobalContext) {
    const quotaSliders = data.sliders.filter((s) => s.category === "quota");
    const quotaSummary = evaluateQuotaTotal(
      quotaSliders,
      data.quotaGroup.totalSlider,
      data.quotaGroup.manualOverride,
      nowMs,
      data.settings.recentExpiredDays,
    );
    const activeGlobal = data.sliders
      .map((s) => evaluateSlider(s, nowMs, data.settings.recentExpiredDays))
      .filter((s) => s.status === "active" && s.category !== "quota");

    const globalLines: string[] = [];
    for (const s of activeGlobal) {
      const notePart = s.note ? ` · 备注：${s.note}` : "";
      globalLines.push(`- ${s.name}：${s.positionSummary}${notePart}`);
    }
    if (quotaSummary.evaluated.status === "active") {
      const q = quotaSummary.evaluated;
      const modeTag =
        quotaSummary.mode === "manual"
          ? "手动设定"
          : `自动汇总 ${quotaSummary.activeAgentCount} 个 Agent`;
      const notePart = q.note ? ` · 备注：${q.note}` : "";
      globalLines.push(`- ${q.name}（${modeTag}）：${q.positionSummary}${notePart}`);
    }

    if (globalLines.length > 0) {
      lines.push("", "### 附：当前全局状态（有效期内）", ...globalLines);
    }
  }

  return lines.join("\n") + "\n";
}

export function formatTaskSnapshotArchiveMarkdown(
  task: TaskStatePanel,
  data: PluginData,
  now: Date = new Date(),
): string {
  const nowIso = formatLocalIso(now);
  const body = renderTaskSnapshotMarkdown(task, data, now).replace(/^##\s+/m, "### ");
  return `## ${fullDateTimeSec(nowIso)} · 单任务状态\n\n${body}`;
}

/**
 * Formats a timestamped Markdown entry for archiving raw slider records in the configured log folder.
 */
export function formatSliderSnapshotMarkdown(data: PluginData, now: Date = new Date()): string {
  const nowIso = formatLocalIso(now);
  const nowMs = now.getTime();
  const quotaSliders = data.sliders.filter((s) => s.category === "quota");
  const quotaSummary = evaluateQuotaTotal(
    quotaSliders,
    data.quotaGroup.totalSlider,
    data.quotaGroup.manualOverride,
    nowMs,
    data.settings.recentExpiredDays,
  );

  const lines: string[] = [`## ${fullDateTimeSec(nowIso)}`, ""];
  let hasAny = false;

  if (
    quotaSummary.evaluated.status === "active" ||
    (data.quotaGroup.manualOverride && quotaSummary.evaluated.value !== null)
  ) {
    hasAny = true;
    const q = quotaSummary.evaluated;
    const modeTag =
      quotaSummary.mode === "manual"
        ? "手动设定"
        : `自动汇总 ${quotaSummary.activeAgentCount} 个 Agent`;
    const notePart = q.note ? ` · 备注：${q.note}` : "";
    lines.push(`- **${q.name}**（${modeTag}）：${q.positionSummary}（TTL ${q.ttlHours}h）${notePart}`);
  }

  for (const s of data.sliders) {
    if (s.value === null) continue;
    hasAny = true;
    const ev = evaluateSlider(s, nowMs, data.settings.recentExpiredDays);
    const label = s.target ? `${s.name} [${s.target}]` : s.name;
    const statusTag =
      ev.status === "active" && ev.remainingMinutes !== null
        ? formatRemainingDuration(ev.remainingMinutes)
        : "已过TTL";
    const notePart = ev.note ? ` · 备注：${ev.note}` : "";
    lines.push(`- **${label}**：${ev.positionSummary}（${statusTag}，TTL ${s.ttlHours}h）${notePart}`);
  }

  if (!hasAny) {
    lines.push("- （本次保存时所有滑块均为未设置状态）");
  }

  lines.push("");
  return lines.join("\n");
}

/**
 * Formats a single-line JSONL record of raw slider values for the configured log folder.
 */
export function formatSliderSnapshotJsonl(data: PluginData, now: Date = new Date()): string {
  const nowIso = formatLocalIso(now);
  const nowMs = now.getTime();
  const quotaSliders = data.sliders.filter((s) => s.category === "quota");
  const quotaSummary = evaluateQuotaTotal(
    quotaSliders,
    data.quotaGroup.totalSlider,
    data.quotaGroup.manualOverride,
    nowMs,
    data.settings.recentExpiredDays,
  );

  const payload = {
    savedAt: nowIso,
    quotaSummary: {
      mode: quotaSummary.mode,
      activeAgentCount: quotaSummary.activeAgentCount,
      value: quotaSummary.evaluated.value,
      status: quotaSummary.evaluated.status,
      note: quotaSummary.evaluated.note,
    },
    sliders: data.sliders
      .filter((s) => s.value !== null || s.note.trim().length > 0)
      .map((s) => ({
        id: s.id,
        name: s.name,
        category: s.category,
        target: s.target,
        value: s.value,
        note: s.note.trim(),
        ttlHours: s.ttlHours,
        updatedAt: s.updatedAt,
      })),
  };

  return JSON.stringify(payload);
}
