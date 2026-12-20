import type { ChapterContent, Flags, GameFile, SceneConfig } from "../api/types";
import { getAccountFiles } from "./files";

/**
 * M2（8.3.1）：章节内多场景（第二章：周工的笔记本 / 2026 你的电脑）纯逻辑。
 * 场景按数组顺序，第一个为默认场景；flags.activeScene 记录当前场景；
 * flags.on2026 与“当前场景是否为 2026 场景”同步维护（以 activeScene 为准修正）。
 */

export const SPECIAL_ICON_IDS = ["recycle-bin", "mail", "browser-2026", "jump-pc", "jump-pc-reenter", "floppy-a"] as const;

/** M2 v0.3（10.2）：A: 软盘虚拟目录 id（其内文件 parentId === "floppy-a"）。 */
export const FLOPPY_ROOT_ID = "floppy-a";

export type SpecialIconId = (typeof SPECIAL_ICON_IDS)[number];

export function isSpecialIconId(id: string): id is SpecialIconId {
  return (SPECIAL_ICON_IDS as readonly string[]).includes(id);
}

/** 场景内桌面条目：内置特殊图标或文件图标。 */
export type SceneDesktopEntry =
  | { kind: "special"; id: SpecialIconId; name: string }
  | { kind: "file"; id: string; name: string; file: GameFile };

/** 章节是否启用了场景系统。 */
export function hasScenes(content: ChapterContent | null | undefined): boolean {
  return Array.isArray(content?.scenes) && content.scenes.length > 0;
}

/** 文件所属场景 id（缺省为章节首个场景）。 */
export function fileScene(content: ChapterContent, file: GameFile): string {
  if (typeof file.scene === "string" && file.scene.trim().length > 0) return file.scene;
  return content.scenes?.[0]?.id ?? "";
}

/** “2026 场景” id：优先取故障转场目标，其次口令配置场景。不硬编码章节名。 */
export function getRealSceneId(content: ChapterContent | null | undefined): string | null {
  if (!content) return null;
  const fromGlitch = content.glitch?.toScene;
  if (typeof fromGlitch === "string" && fromGlitch.trim().length > 0) return fromGlitch;
  const fromPassphrase = content.passphrase?.scene;
  if (typeof fromPassphrase === "string" && fromPassphrase.trim().length > 0) return fromPassphrase;
  return null;
}

/**
 * 章末“时钟跳到当前时间”的触发 flag：
 * M2 v0.3（10.3）：优先取清理/章末配置（filesRescued），其次才回退到合并/反转 flag（兼容未配置 cleanup/chapterEnd 的章节）。
 */
export function getSceneEndFlag(content: ChapterContent | null | undefined): string | null {
  if (!content) return null;
  const candidates = [
    content.cleanup?.flag,
    content.chapterEnd?.flag,
    content.merge?.flag,
    content.whiteCat?.twistTriggerFlag,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) return candidate;
  }
  return null;
}

/** 按 flags.activeScene 解析当前场景（缺失/非法时回退 scenes[0]）；无 scenes 返回 null。 */
export function resolveActiveScene(content: ChapterContent | null | undefined, flags: Flags | undefined | null): SceneConfig | null {
  const scenes = content?.scenes;
  if (!Array.isArray(scenes) || scenes.length === 0) return null;
  const wanted = typeof flags?.activeScene === "string" ? flags.activeScene : null;
  if (wanted) {
    const found = scenes.find((scene) => scene.id === wanted);
    if (found) return found;
  }
  return scenes[0] ?? null;
}

export function getSceneById(content: ChapterContent | null | undefined, sceneId: string | null | undefined): SceneConfig | null {
  if (!content || !sceneId) return null;
  return content.scenes?.find((scene) => scene.id === sceneId) ?? null;
}

/**
 * 修正场景相关 flags（契约 8.3.3）：以 activeScene 为准同步 on2026；
 * activeScene 缺失/非法时按 on2026 或默认首场景补全。
 * 返回需要写入的 flags 片段；无变化返回 null。
 */
export function reconcileSceneFlags(content: ChapterContent | null | undefined, flags: Flags | undefined | null): Record<string, unknown> | null {
  const scenes = content?.scenes;
  if (!Array.isArray(scenes) || scenes.length === 0) return null;
  const realSceneId = getRealSceneId(content);
  const stored = typeof flags?.activeScene === "string" ? flags.activeScene : null;
  const validStored = stored && scenes.some((scene) => scene.id === stored) ? stored : null;
  const currentOn = flags?.on2026 === true;

  let resolvedId = validStored;
  if (!resolvedId) {
    if (currentOn && realSceneId && scenes.some((scene) => scene.id === realSceneId)) {
      resolvedId = realSceneId;
    } else {
      resolvedId = scenes[0]?.id ?? null;
    }
  }
  if (!resolvedId) return null;

  const expectedOn = realSceneId !== null ? resolvedId === realSceneId : false;
  const next: Record<string, unknown> = {};
  if (flags?.activeScene !== resolvedId) next.activeScene = resolvedId;
  if (flags?.on2026 !== expectedOn && (flags?.on2026 !== undefined || expectedOn)) {
    next.on2026 = expectedOn;
  }
  return Object.keys(next).length > 0 ? next : null;
}

/** 现实时间格式（与任务栏一致：HH:MM）。 */
export function formatRealClock(now: Date): string {
  const pad2 = (value: number): string => (value < 10 ? `0${value}` : String(value));
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

export interface SceneClockInfo {
  text: string;
  /** 是否显示现实时间（否则为固定剧情时间） */
  isReal: boolean;
}

/**
 * 场景时钟：
 * - clock.mode === "fixed" → 显示 clock.text；
 * - clock.mode === "real"（或未配置）→ 现实当前时间；
 * - 默认场景（周工笔记本）在章末 flag（M2 v0.3：filesRescued，见 getSceneEndFlag）为 true 后改为现实当前时间。
 */
export function getSceneClock(
  scene: SceneConfig | null,
  content: ChapterContent | null | undefined,
  flags: Flags | undefined | null,
  now: Date,
): SceneClockInfo {
  if (!scene) return { text: formatRealClock(now), isReal: true };
  const mode = scene.clock?.mode ?? "real";
  const endFlag = getSceneEndFlag(content);
  const endReached = endFlag ? flags?.[endFlag] === true : false;
  const primarySceneId = content?.scenes?.[0]?.id ?? null;
  const useReal = mode === "real" || (endReached && scene.id === primarySceneId);
  if (!useReal && typeof scene.clock?.text === "string" && scene.clock.text.length > 0) {
    return { text: scene.clock.text, isReal: false };
  }
  return { text: formatRealClock(now), isReal: true };
}

/** 任务栏场景标识文本。 */
export function getSceneTaskbarLabel(scene: SceneConfig | null | undefined): string | null {
  if (!scene) return null;
  const label =
    typeof scene.taskbarLabel === "string" && scene.taskbarLabel.trim().length > 0
      ? scene.taskbarLabel
      : (scene.label ?? "");
  return label && label.trim().length > 0 ? label : null;
}

/** 内置特殊图标的显示名（数据驱动，来自章节内容；不硬编码谜题答案）。 */
export function specialIconLabel(id: SpecialIconId, content: ChapterContent | null | undefined): string {
  switch (id) {
    case "recycle-bin":
      return "回收站";
    case "mail":
      return "邮件";
    case "browser-2026":
      return "浏览器";
    case "jump-pc":
      return content?.jumpPc?.title?.trim() || content?.jumpPc?.reenter?.name?.trim() || "跳转电脑";
    case "jump-pc-reenter":
      return content?.jumpPc?.reenter?.name?.trim() || content?.jumpPc?.title?.trim() || "跳转电脑";
    case "floppy-a":
      return "A: 软盘";
    default:
      return id;
  }
}

/** 特殊图标对应像素图标 key。 */
export function specialIconKey(id: SpecialIconId): string {
  switch (id) {
    case "recycle-bin":
      return "recycle-bin";
    case "mail":
      return "mail";
    case "browser-2026":
      return "browser";
    case "jump-pc":
    case "jump-pc-reenter":
      return "computer";
    case "floppy-a":
      return "floppy";
    default:
      return "text";
  }
}

/** 特殊图标可见性（如 jump-pc-reenter 需 returnedToZhou；其余场景列出即显示）。 */
export function isSpecialIconVisible(
  id: SpecialIconId,
  content: ChapterContent | null | undefined,
  flags: Flags | undefined | null,
): boolean {
  if (id === "recycle-bin") return content?.files?.some((file) => file.parentId === "recycle-bin") ?? true;
  if (id === "jump-pc-reenter") {
    const showFlag = content?.jumpPc?.reenter?.showIfFlag;
    if (typeof showFlag !== "string" || showFlag.trim().length === 0) return false;
    return flags?.[showFlag] === true;
  }
  return true;
}

/** 当前场景下某账户的全部可见文件（已应用 showIf 与还原覆盖，按 scenes[].scene 过滤）。 */
export function getSceneFiles(
  content: ChapterContent,
  scene: SceneConfig,
  accountId: string,
  flags: Flags | undefined | null,
): GameFile[] {
  return getAccountFiles(content, accountId, flags).filter((file) => fileScene(content, file) === scene.id);
}

/**
 * 场景桌面根文件：按 scene.icons 中列出的文件顺序排列；
 * 未列出但属于该场景根目录的可见文件（如还原后的回收站文件、动态文件）追加在末尾。
 */
export function getSceneRootFiles(
  content: ChapterContent,
  scene: SceneConfig,
  accountId: string,
  flags: Flags | undefined | null,
): GameFile[] {
  const rootFiles = getSceneFiles(content, scene, accountId, flags).filter((file) => file.parentId === null);
  const byId = new Map(rootFiles.map((file) => [file.id, file]));
  const ordered: GameFile[] = [];
  const seen = new Set<string>();
  for (const iconId of scene.icons ?? []) {
    if (isSpecialIconId(iconId)) continue;
    const file = byId.get(iconId);
    if (file && !seen.has(file.id)) {
      ordered.push(file);
      seen.add(file.id);
    }
  }
  for (const file of rootFiles) {
    if (!seen.has(file.id)) {
      ordered.push(file);
      seen.add(file.id);
    }
  }
  return ordered;
}

/** 场景桌面完整条目（内置特殊图标 + 文件），用于桌面图标网格。 */
export function getSceneDesktopEntries(
  content: ChapterContent,
  scene: SceneConfig,
  accountId: string,
  flags: Flags | undefined | null,
): SceneDesktopEntry[] {
  const rootFiles = getSceneFiles(content, scene, accountId, flags).filter((file) => file.parentId === null);
  const byId = new Map(rootFiles.map((file) => [file.id, file]));
  const entries: SceneDesktopEntry[] = [];
  const seen = new Set<string>();
  for (const iconId of scene.icons ?? []) {
    if (seen.has(iconId)) continue;
    if (isSpecialIconId(iconId)) {
      if (!isSpecialIconVisible(iconId, content, flags)) continue;
      entries.push({ kind: "special", id: iconId, name: specialIconLabel(iconId, content) });
      seen.add(iconId);
      continue;
    }
    const file = byId.get(iconId);
    if (file) {
      entries.push({ kind: "file", id: file.id, name: file.name, file });
      seen.add(file.id);
    }
  }
  for (const file of rootFiles) {
    if (seen.has(file.id)) continue;
    entries.push({ kind: "file", id: file.id, name: file.name, file });
    seen.add(file.id);
  }
  return entries;
}

/** 回收站内文件（parentId === "recycle-bin"，已排除已还原文件；按场景过滤）。 */
export function getRecycleBinFiles(
  content: ChapterContent,
  scene: SceneConfig | null,
  accountId: string,
  flags: Flags | undefined | null,
): GameFile[] {
  const all = getAccountFiles(content, accountId, flags).filter((file) => file.parentId === "recycle-bin");
  const filtered = scene ? all.filter((file) => fileScene(content, file) === scene.id) : all;
  return filtered.slice().sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"));
}

/** M2 v0.3（10.2）：A: 软盘内文件（parentId === "floppy-a"；已恢复文件 parentId 视为 null，不再列出）。 */
export function getFloppyFiles(
  content: ChapterContent,
  scene: SceneConfig | null,
  accountId: string,
  flags: Flags | undefined | null,
): GameFile[] {
  const all = getAccountFiles(content, accountId, flags).filter((file) => file.parentId === FLOPPY_ROOT_ID);
  const filtered = scene ? all.filter((file) => fileScene(content, file) === scene.id) : all;
  return filtered.slice().sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"));
}
