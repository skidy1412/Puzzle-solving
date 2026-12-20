import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import type {
  Flags,
  ForgePuzzleConfig,
  RepoAttachment,
  RepoFile,
  RepoIssue,
  Website,
  WebsiteProject,
  ZhouProject,
} from "../api/types";
import { PixelIcon } from "../components/PixelIcon";
import { getVisibleWebsiteProjects, isSiteAccessible } from "../lib/browser";
import { forgeSolvedFlags, getRepoChapterEnd } from "../lib/repo";
import { getRealSceneId, resolveActiveScene } from "../lib/scenes";
import { shouldUseWebSearch } from "../lib/webSearch";
import { useBrowserSession, type BrowserRole } from "../state/browserSession";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";
import { RepoView, type RepoProjectView } from "./RepoView";
import type { AppProps } from "./types";
import { WebSearchView } from "./WebSearchView";

function collaboratorsLabel(collaborators: string[] | undefined): string {
  if (!collaborators || collaborators.length === 0) return "无";
  return collaborators.join("、");
}

function identityLabel(website: Website, role: BrowserRole | null): string {
  if (!role) return "";
  const account = website.accounts.find((item) => item.role === role);
  if (!account) return role === "admin" ? "管理员" : role === "zhou" ? "周工" : role;
  return `${account.displayName}（${account.username}）`;
}

interface DdosStoppedPageProps {
  website: Website;
  projectId: string;
  alreadyCaptured: boolean;
  onBack: () => void;
  onCaptured: () => void;
  flags: Flags;
  onDownloadAttachment: (issue: RepoIssue, flagKey: string) => void;
}

/** 攻击停止后的项目页：状态为“攻击已停止”，提供【抓包】入口与模拟动画。 */
function DdosStoppedPage({
  website,
  projectId,
  alreadyCaptured,
  onBack,
  onCaptured,
  flags,
  onDownloadAttachment,
}: DdosStoppedPageProps): ReactElement {
  const project = website.zhouProjects?.find((item) => item.id === projectId);
  const captureFileName = website.capture?.fileName ?? "capture.txt";

  const [capturing, setCapturing] = useState(false);
  const [progress, setProgress] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const startCapture = (): void => {
    if (timerRef.current !== null) return;
    setCapturing(true);
    setProgress(0);
    let current = 0;
    // 约 2.4 秒完成抓包动画
    timerRef.current = setInterval(() => {
      current = Math.min(100, current + 5);
      setProgress(current);
      if (current >= 100) {
        if (timerRef.current !== null) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setCapturing(false);
        onCaptured();
      }
    }, 120);
  };

  const repoProject: RepoProjectView = {
    ...(project ?? {}),
    id: project?.id ?? projectId,
    name: project?.name ?? projectId,
    description: project?.description ?? "周工的个人项目。",
  };

  const capturePanel = (
    <div className="xp-capture-panel" role="status" aria-label="项目状态与抓包">
      <div className="xp-capture-row">
        <span className="xp-capture-label">Status</span>
        <span className="xp-capture-ok">ATTACK HALTED / 攻击已停止</span>
      </div>
      <div className="xp-capture-row">
        <span className="xp-capture-label">Target</span>
        <span>{project?.id ?? projectId}</span>
      </div>
      <div className="xp-capture-note">
        攻击已停止，服务流量已恢复正常。可在服务器上抓取残留的网络数据包，分析攻击来源。
      </div>

      {capturing && (
        <div className="xp-capture-progress-area">
          <div className="xp-ddos-line">[*] Capturing packets on eth0 ... {progress}%</div>
          <div className="xp-ddos-progress">
            <div className="xp-ddos-progress-fill" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      {!capturing && alreadyCaptured && (
        <div className="xp-ddos-done">抓包完成，已保存到桌面：{captureFileName}</div>
      )}

      <div className="xp-capture-actions">
        <button
          type="button"
          className="xp-btn xp-btn-primary"
          onClick={startCapture}
          disabled={capturing}
        >
          {capturing ? "抓包中…" : alreadyCaptured ? "重新抓包" : "抓包"}
        </button>
      </div>
    </div>
  );

  return (
    <RepoView
      key={`${repoProject.id}:${projectId}`}
      project={repoProject}
      onBack={onBack}
      beforeTabs={capturePanel}
      flags={flags}
      onDownloadAttachment={onDownloadAttachment}
    />
  );
}

/** 模拟浏览器 + CodeHub 内网代码托管网站（纯前端渲染，不发起任何真实网络请求）。 */
export function Browser({ payload }: AppProps): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const flags = chapter?.flags ?? {};
  const website = content?.websites?.[0] ?? null;
  const webSearchMode = shouldUseWebSearch(content, flags, payload.webSearch === true);

  const addressInput = useBrowserSession((s) => s.addressInput);
  const historyIndex = useBrowserSession((s) => s.historyIndex);
  const page = useBrowserSession((s) => s.page);
  const role = useBrowserSession((s) => s.role);
  const usernameInput = useBrowserSession((s) => s.usernameInput);
  const passwordInput = useBrowserSession((s) => s.passwordInput);
  const loginBusy = useBrowserSession((s) => s.loginBusy);
  const loginError = useBrowserSession((s) => s.loginError);

  const init = useBrowserSession((s) => s.init);
  const setAddressInput = useBrowserSession((s) => s.setAddressInput);
  const navigate = useBrowserSession((s) => s.navigate);
  const goBack = useBrowserSession((s) => s.goBack);
  const refresh = useBrowserSession((s) => s.refresh);
  const setUsernameInput = useBrowserSession((s) => s.setUsernameInput);
  const setPasswordInput = useBrowserSession((s) => s.setPasswordInput);
  const submitLogin = useBrowserSession((s) => s.submitLogin);
  const logoutSite = useBrowserSession((s) => s.logoutSite);
  const openProject = useBrowserSession((s) => s.openProject);
  const backToProjects = useBrowserSession((s) => s.backToProjects);
  const setFlag = useGameStore((s) => s.setFlag);
  const setFlags = useGameStore((s) => s.setFlags);
  const validate = useGameStore((s) => s.validate);
  const showNotice = useUiStore((s) => s.showNotice);

  const chapterEndConfig = content?.chapterEnd ?? website?.chapterEnd ?? null;
  const activeScene = content ? resolveActiveScene(content, flags) : null;
  const onRealScene = activeScene !== null && getRealSceneId(content) === activeScene.id;

  useEffect(() => {
    init(flags);
  }, [init, flags]);

  // M2（8.3.6）：2026 场景 / browser-2026 打开的浏览器直接进入「旧闻检索」，不经过 CodeHub/网址输入
  if (webSearchMode && content?.webSearch) {
    return <WebSearchView config={content.webSearch} />;
  }

  const handleGo = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    navigate(addressInput);
  };

  const handleSiteLogin = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (loginBusy) return;
    void submitLogin();
  };

  /** M2（8.2）：Issue 附件下载 → 写 flags[flagKey]=true（立即保存），桌面文件按 showIf 出现。 */
  const handleDownloadAttachment = (issue: RepoIssue, flagKey: string): void => {
    void issue;
    setFlag(flagKey, true, { immediate: true });
  };

  /** M2（8.3.5）：仓库可下载文件【下载】→ 写 flags["downloaded:<fileId>"]=true（立即保存）并提示。 */
  const handleDownloadFile = (file: RepoFile, flagKey: string): void => {
    setFlag(flagKey, true, { immediate: true });
    showNotice(`已下载：${file.path}`);
  };

  /** 第一章 v1.1（§12.1）：提交判断题点选确认 → 走 gameStore.validate（失败按既有规则计 wrongAttempts）。 */
  const handleValidateForge = (puzzleId: string, input: string) => validate(puzzleId, input);

  /** 第一章 v1.1（§12.1）：提交判断题成功 → solvedFlag + 所选提交 hash（立即保存）。 */
  const handleForgeSolved = (config: ForgePuzzleConfig, commitHash: string): void => {
    setFlags(forgeSolvedFlags(config, commitHash), { immediate: true });
  };

  /** 第三章（§13.1）：分支提交附件【下载】→ 写 flags[flagKey]=true（立即保存），桌面按 showIf 出现对应文件。 */
  const handleDownloadBranchAttachment = (attachment: RepoAttachment, flagKey: string): void => {
    setFlag(flagKey, true, { immediate: true });
    showNotice(`已下载：${attachment.name}`);
  };

  const renderSiteHeader = (): ReactElement | null => {
    if (!website) return null;
    return (
      <header className="xp-codehub-header">
        <div className="xp-codehub-logo">
          <PixelIcon name="browser" size={20} />
          <strong>{website.title}</strong>
        </div>
        {role && (
          <div className="xp-codehub-user">
            <span>当前登录：{identityLabel(website, role)}</span>
            <button type="button" className="xp-btn xp-btn-small" onClick={logoutSite}>
              退出登录
            </button>
          </div>
        )}
      </header>
    );
  };

  /** 仓库视图（管理员 projects / 周工 zhouProjects 共用同一套渲染组件）。 */
  const renderRepo = (project: WebsiteProject | ZhouProject | undefined, projectId: string): ReactElement => {
    if (!project) {
      return (
        <div className="xp-codehub-body">
          <button type="button" className="xp-linkbtn" onClick={backToProjects}>
            ← 返回项目列表
          </button>
          <div className="xp-app-empty">项目不存在。</div>
        </div>
      );
    }
    const repoProject: RepoProjectView = {
      ...project,
      description: project.description ?? "周工的个人项目。",
    };
    return (
      <RepoView
        key={`${projectId}:${project.id}`}
        project={repoProject}
        onBack={backToProjects}
        flags={flags}
        onDownloadAttachment={handleDownloadAttachment}
        chapterEnd={getRepoChapterEnd(chapterEndConfig, project.id, flags)}
        onDownloadFile={handleDownloadFile}
        onValidateForge={handleValidateForge}
        onForgeSolved={handleForgeSolved}
        onDownloadBranchAttachment={handleDownloadBranchAttachment}
      />
    );
  };

  const renderProjectSummary = (item: WebsiteProject | ZhouProject): ReactElement => {
    const collaborators = item.collaborators ?? [];
    const visibility = (item as WebsiteProject).visibility;
    return (
      <span className="xp-repo-cardmeta">
        {visibility === "private" && <span className="xp-repo-tag xp-repo-tag-private">私有</span>}
        {visibility === "public" && <span className="xp-repo-tag">公开</span>}
        {collaborators.length > 0 && (
          <span className="xp-repo-badge">协作者：{collaboratorsLabel(collaborators)}</span>
        )}
        {item.language && <span className="xp-repo-tag">{item.language}</span>}
        {item.updatedAt && <span className="xp-repo-updated">更新于 {item.updatedAt}</span>}
        {typeof item.stars === "number" && <span className="xp-repo-stat">★ {item.stars}</span>}
      </span>
    );
  };

  const renderPage = (): ReactElement => {
    if (!website) {
      return (
        <div className="xp-browser-error">
          <h2>无法访问此网站</h2>
          <p>没有可用的站点数据。</p>
        </div>
      );
    }

    if (page.type === "start") {
      // 仅含 scenes 的章节（第二章）在起始页提供内网代码站快捷入口；第一章保持原有起始页不变
      const canQuickOpenSite =
        website !== null &&
        !onRealScene &&
        content !== null &&
        Array.isArray(content.scenes) &&
        content.scenes.length > 0 &&
        isSiteAccessible(content, flags);
      return (
        <div className="xp-browser-start">
          <PixelIcon name="browser" size={48} />
          <h2>冲浪浏览器 2003</h2>
          <p>在地址栏输入网址，按回车或点击「前往」。</p>
          {canQuickOpenSite && (
            <div className="xp-browser-quicklink">
              <p>
                内网代码站：<code>{website.domain}</code>
              </p>
              <button
                type="button"
                className="xp-btn xp-btn-primary"
                onClick={() => navigate(website.domain)}
              >
                打开 {website.title}
              </button>
            </div>
          )}
          {/* 2026 场景的浏览器由 WebSearchView 接管（旧闻检索首页），不显示本起始页 */}
        </div>
      );
    }

    if (page.type === "unreachable") {
      return (
        <div className="xp-browser-error">
          <h2>无法访问此网站</h2>
          <p>找不到 {page.url} 的服务器 IP 地址。</p>
          <p>请检查网址是否正确，或稍后重试。</p>
        </div>
      );
    }

    if (page.type === "codehub-login") {
      // M2 v0.3（10.2）：未登录也能查看公开项目（public），无需影子账号登录
      const publicProjects = getVisibleWebsiteProjects(website, null);
      return (
        <div className="xp-codehub">
          {renderSiteHeader()}
          <div className="xp-codehub-login">
            <div className="xp-codehub-login-card xp-raised">
              <div className="xp-codehub-login-brand">
                <PixelIcon name="browser" size={32} />
                <div className="xp-codehub-login-title">
                  CodeHub ·{" "}
                  <span className="xp-codehub-login-sub">内部代码托管平台（仅限公司内网访问）</span>
                </div>
              </div>
              <form onSubmit={handleSiteLogin} className="xp-codehub-login-form">
                <label className="xp-field">
                  <span className="xp-field-label">用户名</span>
                  <input
                    className="xp-input"
                    type="text"
                    value={usernameInput}
                    onChange={(event) => setUsernameInput(event.target.value)}
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    aria-label="用户名"
                  />
                </label>
                <label className="xp-field">
                  <span className="xp-field-label">密码</span>
                  <input
                    className="xp-input"
                    type="password"
                    value={passwordInput}
                    onChange={(event) => setPasswordInput(event.target.value)}
                    autoComplete="off"
                    aria-label="密码"
                  />
                </label>
                <div className="xp-mail-error" role="alert">
                  {loginError === "wrong"
                    ? "用户名或密码错误"
                    : loginError === "network"
                      ? "无法连接服务器，请稍后重试"
                      : ""}
                </div>
                <div className="xp-codehub-login-actions">
                  <button type="submit" className="xp-btn xp-btn-primary" disabled={loginBusy}>
                    {loginBusy ? "登录中…" : "登录"}
                  </button>
                </div>
              </form>
            </div>
            {publicProjects.length > 0 && (
              <div className="xp-codehub-public">
                <h3 className="xp-codehub-public-title">公开项目（{publicProjects.length}）</h3>
                <div className="xp-repo-list">
                  {publicProjects.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="xp-repo-card"
                      onClick={() => openProject(item.id)}
                    >
                      <span className="xp-repo-name">{item.name}</span>
                      <span className="xp-repo-desc">{item.description}</span>
                      {renderProjectSummary(item)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }

    if (page.type === "codehub-admin") {
      const project = page.projectId
        ? website.projects.find((item) => item.id === page.projectId)
        : undefined;
      if (page.projectId) {
        return (
          <div className="xp-codehub">
            {renderSiteHeader()}
            {renderRepo(project, page.projectId)}
          </div>
        );
      }
      return (
        <div className="xp-codehub">
          {renderSiteHeader()}
          <div className="xp-codehub-body">
            <h2 className="xp-codehub-h2">老林的项目（{website.projects.length}）</h2>
            <div className="xp-repo-list">
              {website.projects.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="xp-repo-card"
                  onClick={() => openProject(item.id)}
                >
                  <span className="xp-repo-name">{item.name}</span>
                  <span className="xp-repo-desc">{item.description}</span>
                  {renderProjectSummary(item)}
                </button>
              ))}
            </div>
          </div>
        </div>
      );
    }

    if (page.type === "codehub-zhou") {
      const zhouProject = page.projectId
        ? website.zhouProjects.find((item) => item.id === page.projectId)
        : undefined;
      if (page.projectId) {
        return (
          <div className="xp-codehub">
            {renderSiteHeader()}
            {renderRepo(zhouProject, page.projectId)}
          </div>
        );
      }
      return (
        <div className="xp-codehub">
          {renderSiteHeader()}
          <div className="xp-codehub-body">
            <h2 className="xp-codehub-h2">周工的个人项目（{website.zhouProjects.length}）</h2>
            <div className="xp-repo-list">
              {website.zhouProjects.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="xp-repo-card"
                  onClick={() => openProject(item.id)}
                >
                  <span className="xp-repo-name">
                    {item.name}
                    {item.underAttack &&
                      (flags.ddosStopped === true ? (
                        <span className="xp-badge-safe">攻击已停止</span>
                      ) : (
                        <span className="xp-badge-danger">遭受攻击</span>
                      ))}
                  </span>
                  <span className="xp-repo-desc">{item.description ?? "周工的个人项目。"}</span>
                  {renderProjectSummary(item)}
                </button>
              ))}
            </div>
          </div>
        </div>
      );
    }

    // M2（8.3.5）：任意角色（影子账号 wk）的项目列表 / 仓库页；private 仅 owner（当前登录用户名）可见
    if (page.type === "codehub-user") {
      const visibleProjects = getVisibleWebsiteProjects(website, role);
      const account = role ? (website.accounts.find((item) => item.role === role) ?? null) : null;
      if (page.projectId) {
        const project = visibleProjects.find((item) => item.id === page.projectId);
        return (
          <div className="xp-codehub">
            {renderSiteHeader()}
            {renderRepo(project, page.projectId)}
          </div>
        );
      }
      return (
        <div className="xp-codehub">
          {renderSiteHeader()}
          <div className="xp-codehub-body">
            <h2 className="xp-codehub-h2">
              {account ? `${account.displayName} 的仓库` : role ? "仓库" : "公开项目"}（{visibleProjects.length}）
            </h2>
            {visibleProjects.length === 0 ? (
              <div className="xp-app-empty">暂无可见项目。</div>
            ) : (
              <div className="xp-repo-list">
                {visibleProjects.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="xp-repo-card"
                    onClick={() => openProject(item.id)}
                  >
                    <span className="xp-repo-name">{item.name}</span>
                    <span className="xp-repo-desc">{item.description}</span>
                    {renderProjectSummary(item)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }

    // 攻击已停止后的项目页（触发全屏攻击时覆盖层在 App 顶层接管）
    if (page.type === "ddos-stopped") {
      return (
        <div className="xp-codehub">
          {renderSiteHeader()}
          <DdosStoppedPage
            website={website}
            projectId={page.projectId}
            alreadyCaptured={flags.packetCaptured === true}
            onBack={backToProjects}
            onCaptured={() => setFlag("packetCaptured", true, { immediate: true })}
            flags={flags}
            onDownloadAttachment={handleDownloadAttachment}
          />
        </div>
      );
    }

    return (
      <div className="xp-codehub">
        {renderSiteHeader()}
        <div className="xp-codehub-body">
          <button type="button" className="xp-linkbtn" onClick={backToProjects}>
            ← 返回项目列表
          </button>
          <div className="xp-app-empty">项目不存在。</div>
        </div>
      </div>
    );
  };

  return (
    <div className="xp-browser">
      <div className="xp-browser-toolbar">
        <button
          type="button"
          className="xp-btn xp-btn-small"
          onClick={goBack}
          disabled={historyIndex <= 0}
          title="后退"
        >
          ← 后退
        </button>
        <button type="button" className="xp-btn xp-btn-small" onClick={refresh} title="刷新">
          刷新
        </button>
        <form className="xp-browser-addressform" onSubmit={handleGo}>
          <input
            className="xp-input xp-browser-address"
            type="text"
            value={addressInput}
            onChange={(event) => setAddressInput(event.target.value)}
            placeholder="输入网址，例如 http://..."
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-label="地址栏"
          />
          <button type="submit" className="xp-btn xp-btn-small">
            前往
          </button>
        </form>
      </div>
      <div className="xp-browser-viewport">{renderPage()}</div>
    </div>
  );
}
