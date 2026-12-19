import type { Website, WebsiteAccount } from "../api/types";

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
