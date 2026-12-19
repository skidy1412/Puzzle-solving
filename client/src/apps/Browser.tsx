import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import type { Website, WebsiteProject } from "../api/types";
import { PixelIcon } from "../components/PixelIcon";
import { useBrowserSession, type BrowserRole } from "../state/browserSession";
import { useGameStore } from "../state/gameStore";
import type { AppProps } from "./types";

function collaboratorsLabel(collaborators: string[] | undefined): string {
  if (!collaborators || collaborators.length === 0) return "无";
  return collaborators.map((name) => (name === "周一" ? "周一（周工）" : name)).join("、");
}

function identityLabel(website: Website, role: BrowserRole | null): string {
  if (!role) return "";
  const account = website.accounts.find((item) => item.role === role);
  if (!account) return role === "admin" ? "管理员" : "周一";
  return `${account.displayName}（${account.username}）`;
}

interface DdosStoppedPageProps {
  website: Website;
  projectId: string;
  alreadyCaptured: boolean;
  onBack: () => void;
  onCaptured: () => void;
}

/** 攻击停止后的项目页：状态为“攻击已停止”，提供【抓包】入口与模拟动画。 */
function DdosStoppedPage({
  website,
  projectId,
  alreadyCaptured,
  onBack,
  onCaptured,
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

  const readme = `# ${project?.id ?? projectId}\n\n${project?.description ?? "周一的个人项目。"}\n\n## 文件\n- README.md\n- src/main.ts\n- src/utils.ts\n- .gitignore`;

  return (
    <div className="xp-codehub-body">
      <button type="button" className="xp-linkbtn" onClick={onBack}>
        ← 返回项目列表
      </button>
      <div className="xp-repo-detail">
        <h2 className="xp-repo-detail-title">{project?.name ?? projectId}</h2>
        <div className="xp-repo-detail-meta">
          <span>合作者：无</span>
        </div>
        <div className="xp-repo-detail-desc">{project?.description ?? "周一的个人项目。"}</div>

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

        <div className="xp-readme xp-sunken">
          <div className="xp-readme-title">README.md</div>
          <pre className="xp-readme-body">{readme}</pre>
        </div>
      </div>
    </div>
  );
}

/** 模拟浏览器 + CodeHub 内网代码托管网站（纯前端渲染，不发起任何真实网络请求）。 */
export function Browser(_props: AppProps): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const flags = chapter?.flags ?? {};
  const website = content?.websites?.[0] ?? null;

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

  useEffect(() => {
    init(flags);
  }, [init, flags]);

  const handleGo = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    navigate(addressInput);
  };

  const handleSiteLogin = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (loginBusy) return;
    void submitLogin();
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

  const renderProjectDetail = (project: WebsiteProject | undefined, extra?: ReactElement): ReactElement => {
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
    return (
      <div className="xp-codehub-body">
        <button type="button" className="xp-linkbtn" onClick={backToProjects}>
          ← 返回项目列表
        </button>
        <div className="xp-repo-detail">
          <h2 className="xp-repo-detail-title">{project.name}</h2>
          <div className="xp-repo-detail-meta">
            <span>合作者：{collaboratorsLabel(project.collaborators)}</span>
          </div>
          <div className="xp-repo-detail-desc">{project.description}</div>
          <div className="xp-readme xp-sunken">
            <div className="xp-readme-title">README.md</div>
            <pre className="xp-readme-body">{`# ${project.id}\n\n${project.description}\n\n## 文件\n- README.md\n- src/main.ts\n- src/utils.ts\n- .gitignore`}</pre>
          </div>
          {extra}
        </div>
      </div>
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
      return (
        <div className="xp-browser-start">
          <PixelIcon name="browser" size={48} />
          <h2>冲浪浏览器 2003</h2>
          <p>在地址栏输入网址，按回车或点击「前往」。</p>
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
            {renderProjectDetail(project)}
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
                  <span className="xp-repo-meta">合作者：{collaboratorsLabel(item.collaborators)}</span>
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
        if (zhouProject) {
          return (
            <div className="xp-codehub">
              {renderSiteHeader()}
              {renderProjectDetail(
                {
                  id: zhouProject.id,
                  name: zhouProject.name,
                  description: zhouProject.description ?? "周一的个人项目。",
                  collaborators: [],
                },
              )}
            </div>
          );
        }
        return (
          <div className="xp-codehub">
            {renderSiteHeader()}
            {renderProjectDetail(undefined)}
          </div>
        );
      }
      return (
        <div className="xp-codehub">
          {renderSiteHeader()}
          <div className="xp-codehub-body">
            <h2 className="xp-codehub-h2">周一的个人项目（{website.zhouProjects.length}）</h2>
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
                  <span className="xp-repo-desc">{item.description ?? "周一的个人项目。"}</span>
                </button>
              ))}
            </div>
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
          />
        </div>
      );
    }

    return (
      <div className="xp-codehub">
        {renderSiteHeader()}
        {renderProjectDetail(undefined)}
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
