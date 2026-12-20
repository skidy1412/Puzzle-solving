import { describe, expect, it } from "vitest";
import type { Website } from "../api/types";
import {
  findSiteAccount,
  matchesSiteDomain,
  normalizeAddress,
  siteLoginFlag,
  siteRoleFromFlags,
} from "./browser";

const website: Website = {
  domain: "http://codehub.internal",
  title: "CodeHub 内网代码托管",
  accounts: [
    { username: "alpha", role: "admin", puzzleId: "pz-site-admin-login", displayName: "管理员" },
    { username: "beta", role: "zhou", puzzleId: "pz-site-zhou-login", displayName: "周工" },
  ],
  projects: [],
  zhouProjects: [],
  capture: { fileName: "capture.txt", content: "log" },
};

describe("normalizeAddress", () => {
  it("自动补全 http:// 并去掉末尾斜杠", () => {
    expect(normalizeAddress("codehub.internal")).toBe("http://codehub.internal");
    expect(normalizeAddress("  http://codehub.internal/  ")).toBe("http://codehub.internal");
    expect(normalizeAddress("http://codehub.internal///")).toBe("http://codehub.internal");
  });

  it("统一小写 scheme 与 host", () => {
    expect(normalizeAddress("HTTP://CodeHub.Internal")).toBe("http://codehub.internal");
  });

  it("保留路径与 https，并支持空输入", () => {
    expect(normalizeAddress("https://codehub.internal")).toBe("https://codehub.internal");
    expect(normalizeAddress("http://codehub.internal/a")).toBe("http://codehub.internal/a");
    expect(normalizeAddress("")).toBeNull();
    expect(normalizeAddress("   ")).toBeNull();
  });
});

describe("matchesSiteDomain", () => {
  it("仅匹配配置的站点域名（含自动补协议与末尾斜杠）", () => {
    expect(matchesSiteDomain("codehub.internal", "http://codehub.internal")).toBe(true);
    expect(matchesSiteDomain("http://codehub.internal/", "http://codehub.internal")).toBe(true);
    expect(matchesSiteDomain("HTTP://CODEHUB.INTERNAL", "http://codehub.internal")).toBe(true);
  });

  it("不匹配其他域名、协议或子路径", () => {
    expect(matchesSiteDomain("https://codehub.internal", "http://codehub.internal")).toBe(false);
    expect(matchesSiteDomain("http://codehub.internal/repo", "http://codehub.internal")).toBe(false);
    expect(matchesSiteDomain("http://example.com", "http://codehub.internal")).toBe(false);
    expect(matchesSiteDomain("", "http://codehub.internal")).toBe(false);
  });
});

describe("站点账号解析与登录 flag", () => {
  it("按用户名精确/忽略大小写匹配账号", () => {
    expect(findSiteAccount(website, "alpha")?.role).toBe("admin");
    expect(findSiteAccount(website, "  BETA ")?.role).toBe("zhou");
    expect(findSiteAccount(website, "nobody")).toBeNull();
    expect(findSiteAccount(website, "")).toBeNull();
  });

  it("角色映射到 flag", () => {
    expect(siteLoginFlag("admin")).toBe("siteAdminLoggedIn");
    expect(siteLoginFlag("zhou")).toBe("siteZhouLoggedIn");
    expect(siteLoginFlag("other")).toBeNull();
  });

  it("从 flags 恢复角色（周工优先）", () => {
    expect(siteRoleFromFlags({})).toBeNull();
    expect(siteRoleFromFlags({ siteAdminLoggedIn: true })).toBe("admin");
    expect(siteRoleFromFlags({ siteZhouLoggedIn: true })).toBe("zhou");
    expect(siteRoleFromFlags({ siteAdminLoggedIn: true, siteZhouLoggedIn: true })).toBe("zhou");
  });
});
