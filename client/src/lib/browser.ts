import type { ChapterContent, Flags, Website, WebsiteAccount, WebsiteProject } from "../api/types";

/**
 * 模拟浏览器纯逻辑：地址规范化、域名匹配、网站账号解析。
 * 不发起任何真实网络请求。
 */

/** 规范化地址：自动补 http://，去掉末尾斜杠。无法识别时返回 null。 */
export function normalizeAddress(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    s = "http://" + s;
  }
  // 去掉末尾的一个或多个斜杠
  s = s.replace(/\/+$/, "");
  try {
    const url = new URL(s);
    if (!url.hostname) return null;
    // 统一小写 scheme + host，保留路径
    return `${url.protocol.toLowerCase()}//${url.host.toLowerCase()}${url.pathname === "/" ? "" : url.pathname}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/** 地址是否匹配目标站点域名（仅识别网站配置的 domain）。 */
export function matchesSiteDomain(raw: string, domain: string): boolean {
  const a = normalizeAddress(raw);
  const b = normalizeAddress(domain);
  if (!a || !b) return false;
  return a.toLowerCase() === b.toLowerCase();
}

/** 按用户名在网站账号配置中匹配账号（先精确、后忽略大小写）。 */
export function findSiteAccount(website: Website, username: string): WebsiteAccount | null {
  const name = username.trim();
  if (!name) return null;
  const exact = website.accounts.find((account) => account.username === name);
  if (exact) return exact;
  const lower = name.toLowerCase();
  return website.accounts.find((account) => account.username.toLowerCase() === lower) ?? null;
}

export function siteLoginFlag(role: string): "siteAdminLoggedIn" | "siteZhouLoggedIn" | null {
  if (role === "admin") return "siteAdminLoggedIn";
  if (role === "zhou") return "siteZhouLoggedIn";
  return null;
}

export function siteRoleFromFlags(flags: Record<string, unknown> | undefined | null): "admin" | "zhou" | null {
  if (flags?.siteZhouLoggedIn === true) return "zhou";
  if (flags?.siteAdminLoggedIn === true) return "admin";
  return null;
}

/**
 * M2（8.3.5）：内网站点可访问性。
 * 第一章沿用 siteDomainUnlocked（从邮件里得知网址）；含 scenes 的章节（第二章）没有域名解锁线索链，
 * 直接可在地址栏访问 / 通过起始页快捷入口进入。
 */
export function isSiteAccessible(
  content: Pick<ChapterContent, "scenes"> | null | undefined,
  flags: Flags | undefined | null,
): boolean {
  if (flags?.siteDomainUnlocked === true) return true;
  return Array.isArray(content?.scenes) && content.scenes.length > 0;
}

/**
 * 会话标记（sessionStorage）解析当前登录角色：
 * - marker 为 null：按历史 flags 恢复（admin/zhou）；
 * - marker 为 "logged-out"：未登录；
 * - marker 为 admin/zhou：仅当对应历史 flag 仍为 true 时有效，否则回退 flags；
 * - marker 为其他角色（第二章影子账号 wk）：若站点账号配置中存在该角色则保持，否则回退 flags。
 */
export function resolveCodehubRoleFromMarker(
  marker: string | null,
  flags: Flags | undefined | null,
  website: Website | null | undefined,
): string | null {
  if (marker === "logged-out") return null;
  if (marker === null) return siteRoleFromFlags(flags);
  const flag = siteLoginFlag(marker);
  if (flag) return flags?.[flag] === true ? marker : siteRoleFromFlags(flags);
  if (website?.accounts?.some((account) => account.role === marker)) return marker;
  return siteRoleFromFlags(flags);
}

/** 当前角色对应的账号用户名（用于私有仓库可见性判定）；未登录返回 null。 */
export function viewerUsernameForRole(website: Website | null | undefined, role: string | null | undefined): string | null {
  if (!website || !role) return null;
  return website.accounts?.find((account) => account.role === role)?.username ?? null;
}

/**
 * M2（8.3.5）：项目可见性。
 * - 未登录访客（viewerUsername === null）：仅显式 visibility === "public" 的项目可见
 *   （BUG-306-01：第一章旧项目未声明 visibility，不能当作公开项目泄露）；
 * - 已登录：visibility !== "private" 或 owner === 当前登录用户名。
 */
export function canViewProject(
  project: Pick<WebsiteProject, "visibility" | "owner"> | null | undefined,
  viewerUsername: string | null,
): boolean {
  if (!project) return false;
  if (viewerUsername === null) return project.visibility === "public";
  if (project.visibility !== "private") return true;
  return project.owner === viewerUsername;
}

/** M2（8.3.5）：当前角色可见的 projects[]（保持原顺序）。 */
export function getVisibleWebsiteProjects(website: Website | null | undefined, role: string | null | undefined): WebsiteProject[] {
  if (!website) return [];
  const viewer = viewerUsernameForRole(website, role);
  return (website.projects ?? []).filter((project) => canViewProject(project, viewer));
}
