import { describe, expect, it } from "vitest";
import type { ChapterContent, ChapterEndConfig, Website } from "../api/types";
import {
  canViewProject,
  getVisibleWebsiteProjects,
  isSiteAccessible,
  resolveCodehubRoleFromMarker,
  viewerUsernameForRole,
} from "./browser";
import { getRepoChapterEnd, repoFileDownloadFlag } from "./repo";

const website: Website = {
  domain: "http://codehub.internal",
  title: "CodeHub 单元测试",
  accounts: [
    { username: "shadow-user", role: "worker", puzzleId: "pz-fake-shadow", displayName: "影子" },
    { username: "alpha", role: "admin", puzzleId: "pz-admin", displayName: "管理员" },
  ],
  projects: [
    {
      id: "private-own",
      name: "private-own",
      description: "单元私有",
      collaborators: [],
      visibility: "private",
      owner: "shadow-user",
      files: [{ path: "note.txt", content: "unit" }],
    },
    {
      id: "public-one",
      name: "public-one",
      description: "公开",
      collaborators: [],
      visibility: "public",
    },
    { id: "legacy-undefined", name: "legacy-undefined", description: "未声明可见性", collaborators: [] },
    {
      id: "private-other",
      name: "private-other",
      description: "他人私有",
      collaborators: [],
      visibility: "private",
      owner: "someone-else",
    },
  ],
  zhouProjects: [],
};

const contentWithScenes = { scenes: [{ id: "s1" }] } as unknown as Pick<ChapterContent, "scenes">;

describe("内网站点访问与角色恢复（M2 8.3.5）", () => {
  it("isSiteAccessible：第一章需 siteDomainUnlocked；含 scenes 的章节直接可访问", () => {
    expect(isSiteAccessible({ scenes: undefined }, {})).toBe(false);
    expect(isSiteAccessible({ scenes: [] }, {})).toBe(false);
    expect(isSiteAccessible({ scenes: undefined }, { siteDomainUnlocked: true })).toBe(true);
    expect(isSiteAccessible(contentWithScenes, {})).toBe(true);
  });

  it("会话标记：章节角色只在站点账号中存在时保持；admin/zhou 仍按历史 flag", () => {
    expect(resolveCodehubRoleFromMarker(null, {}, website)).toBeNull();
    expect(resolveCodehubRoleFromMarker(null, { siteAdminLoggedIn: true }, website)).toBe("admin");
    expect(resolveCodehubRoleFromMarker("logged-out", { siteAdminLoggedIn: true }, website)).toBeNull();
    expect(resolveCodehubRoleFromMarker("admin", { siteAdminLoggedIn: true }, website)).toBe("admin");
    expect(resolveCodehubRoleFromMarker("admin", { siteAdminLoggedIn: false }, website)).toBeNull();
    expect(resolveCodehubRoleFromMarker("worker", {}, website)).toBe("worker");
    expect(resolveCodehubRoleFromMarker("unknown-role", { siteAdminLoggedIn: true }, website)).toBe("admin");
  });
});

describe("CodeHub 项目可见性（M2 8.3.5）", () => {
  it("private 仅 owner === 当前登录用户名可见；未登录不可见", () => {
    expect(canViewProject({ visibility: "public" }, null)).toBe(true);
    expect(canViewProject({ visibility: "private", owner: "shadow-user" }, null)).toBe(false);
    expect(canViewProject({ visibility: "private", owner: "shadow-user" }, "shadow-user")).toBe(true);
    expect(canViewProject({ visibility: "private", owner: "shadow-user" }, "someone-else")).toBe(false);
    expect(canViewProject({ visibility: "private" }, "shadow-user")).toBe(false);
  });

  it("BUG-306-01：未声明 visibility 的项目仅对已登录账号可见，未登录访客不可见", () => {
    expect(canViewProject({}, null)).toBe(false);
    expect(canViewProject(undefined, null)).toBe(false);
    expect(canViewProject({}, "alpha")).toBe(true);
    expect(canViewProject({ visibility: "public" }, "alpha")).toBe(true);
  });

  it("按角色用户名过滤 projects[]", () => {
    expect(viewerUsernameForRole(website, "worker")).toBe("shadow-user");
    expect(viewerUsernameForRole(website, "missing")).toBeNull();
    expect(viewerUsernameForRole(website, null)).toBeNull();
    // 未登录访客只看见显式 public，未声明 visibility 的 legacy 项目不可见
    expect(getVisibleWebsiteProjects(website, null).map((p) => p.id)).toEqual(["public-one"]);
    expect(getVisibleWebsiteProjects(website, "worker").map((p) => p.id)).toEqual([
      "private-own",
      "public-one",
      "legacy-undefined",
    ]);
    expect(getVisibleWebsiteProjects(website, "admin").map((p) => p.id)).toEqual([
      "public-one",
      "legacy-undefined",
    ]);
    expect(getVisibleWebsiteProjects(null, "worker")).toEqual([]);
  });
});

describe("仓库文件下载与章末动态（M2 8.3.5）", () => {
  it("下载 flag 键：fileId 优先，否则 path；均加 downloaded: 前缀", () => {
    expect(repoFileDownloadFlag({ fileId: "handover-unit", path: "dir/a.md" })).toBe("downloaded:handover-unit");
    expect(repoFileDownloadFlag({ path: "/dir/a.md" })).toBe("downloaded:dir/a.md");
  });

  it("getRepoChapterEnd：flag 为 true 且仓库匹配时返回分支与新提交（不硬编码内容）", () => {
    const config: ChapterEndConfig = {
      flag: "fakeMerged",
      repoId: "repo-unit",
      branch: "unit-branch",
      commit: { author: "unit-author", message: "unit-message", timeLabel: "今天 00:00" },
    };
    expect(getRepoChapterEnd(config, "repo-unit", {})).toBeNull();
    expect(getRepoChapterEnd(config, "repo-unit", { fakeMerged: true })).toEqual({
      branch: "unit-branch",
      commit: { hash: "", author: "unit-author", message: "unit-message", time: "今天 00:00" },
    });
    expect(getRepoChapterEnd(config, "other-repo", { fakeMerged: true })).toBeNull();
    expect(getRepoChapterEnd(null, "repo-unit", { fakeMerged: true })).toBeNull();
    // 未配置 repoId 时不做仓库过滤
    expect(getRepoChapterEnd({ flag: "fakeMerged", branch: "b" }, "any-repo", { fakeMerged: true })).toEqual({
      branch: "b",
    });
  });
});
