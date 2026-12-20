import { useMemo, useState, type ReactElement, type ReactNode } from "react";
import type { Flags, RepoData, RepoFile, RepoIssue } from "../api/types";
import { PixelIcon } from "../components/PixelIcon";
import {
  buildRepoTree,
  findRepoFile,
  getVisibleIssues,
  issueAttachmentFlag,
  normalizeIssueStatus,
  normalizeRepoFiles,
  pickDefaultRepoFile,
  repoFileDownloadFlag,
  repoFileLanguage,
  shortCommitHash,
  toCodeLines,
  type RepoChapterEndView,
  type RepoTreeNode,
} from "../lib/repo";

/** 仓库视图所需的项目字段（projects[] 与 zhouProjects[] 均满足）。 */
export interface RepoProjectView extends RepoData {
  id: string;
  name: string;
}

interface RepoViewProps {
  project: RepoProjectView;
  onBack: () => void;
  /** 可选：在仓库头部与 Tab 之间插入的附加区域（如攻击已停止的抓包面板）。 */
  beforeTabs?: ReactNode;
  /** M2（8.2）：当前章节 flags，用于 Issue 条件可见与附件已下载状态。 */
  flags?: Flags;
  /** M2（8.2）：点击 Issue 附件【下载】时回调，参数为应写入的 flag 键。 */
  onDownloadAttachment?: (issue: RepoIssue, flagKey: string) => void;
  /** M2（8.3.5）：章末动态（flag 触发后显示的新提交与新分支，来自 content.chapterEnd）。 */
  chapterEnd?: RepoChapterEndView | null;
  /** M2（8.3.5）：点击可下载文件【下载】时回调，参数为应写入的 flag 键。 */
  onDownloadFile?: (file: RepoFile, flagKey: string) => void;
}

type RepoTab = "files" | "commits" | "issues";

interface TreeNodesProps {
  nodes: RepoTreeNode[];
  depth: number;
  activePath: string;
  collapsed: Set<string>;
  onToggleFolder: (path: string) => void;
  onSelectFile: (path: string) => void;
}

function TreeNodes({
  nodes,
  depth,
  activePath,
  collapsed,
  onToggleFolder,
  onSelectFile,
}: TreeNodesProps): ReactElement {
  return (
    <>
      {nodes.map((node) => {
        if (node.type === "folder") {
          const isCollapsed = collapsed.has(node.path);
          return (
            <li key={node.path} className="xp-tree-item" role="treeitem" aria-expanded={!isCollapsed}>
              <button
                type="button"
                className="xp-tree-row xp-tree-folder"
                style={{ paddingLeft: 6 + depth * 14 }}
                onClick={() => onToggleFolder(node.path)}
              >
                <span className="xp-tree-caret" aria-hidden="true">
                  {isCollapsed ? "▸" : "▾"}
                </span>
                <span className="xp-tree-name">{node.name}</span>
              </button>
              {!isCollapsed && node.children.length > 0 && (
                <ul className="xp-tree-list" role="group">
                  <TreeNodes
                    nodes={node.children}
                    depth={depth + 1}
                    activePath={activePath}
                    collapsed={collapsed}
                    onToggleFolder={onToggleFolder}
                    onSelectFile={onSelectFile}
                  />
                </ul>
              )}
            </li>
          );
        }
        return (
          <li key={node.path} className="xp-tree-item" role="treeitem" aria-selected={activePath === node.path}>
            <button
              type="button"
              className={`xp-tree-row xp-tree-file ${activePath === node.path ? "is-active" : ""}`}
              style={{ paddingLeft: 20 + depth * 14 }}
              title={node.path}
              onClick={() => onSelectFile(node.path)}
            >
              <span className="xp-tree-name">{node.name}</span>
            </button>
          </li>
        );
      })}
    </>
  );
}

interface IssueAttachmentBlockProps {
  issue: RepoIssue;
  flags?: Flags;
  onDownloadAttachment?: (issue: RepoIssue, flagKey: string) => void;
}

/** M2（8.2）：Issue 附件区：显示附件名/大小与【下载】按钮；下载写 flag（已下载后禁用）。 */
function IssueAttachmentBlock({
  issue,
  flags,
  onDownloadAttachment,
}: IssueAttachmentBlockProps): ReactElement | null {
  const attachment = issue.attachment;
  if (!attachment) return null;
  const flagKey = issueAttachmentFlag(attachment);
  const downloaded = flags?.[flagKey] === true;
  return (
    <div className="xp-issue-attachment" aria-label="附件">
      <span className="xp-issue-attachment-label">附件</span>
      <span className="xp-issue-attachment-name">{attachment.name}</span>
      {attachment.sizeLabel && (
        <span className="xp-issue-attachment-size">{attachment.sizeLabel}</span>
      )}
      <button
        type="button"
        className="xp-btn xp-btn-small xp-btn-primary"
        disabled={downloaded || !onDownloadAttachment}
        onClick={() => onDownloadAttachment?.(issue, flagKey)}
      >
        {downloaded ? "已下载" : (attachment.downloadLabel ?? "下载")}
      </button>
      {downloaded && <span className="xp-issue-attachment-hint">已保存到当前账户桌面</span>}
    </div>
  );
}

/**
 * CodeHub 仓库视图（纯前端渲染，数据全部来自 content.websites[0]；不发起任何网络请求）。
 * 文件内容仅以文本节点渲染在 <pre> 中，不执行、不注入任何 HTML。
 */
export function RepoView({
  project,
  onBack,
  beforeTabs,
  flags,
  onDownloadAttachment,
  chapterEnd,
  onDownloadFile,
}: RepoViewProps): ReactElement {
  const files = useMemo(() => normalizeRepoFiles(project.files), [project.files]);
  const tree = useMemo(() => buildRepoTree(files), [files]);
  const commits = project.commits ?? [];
  const endCommit = chapterEnd?.commit ?? null;
  const displayCommits = endCommit ? [endCommit, ...commits] : commits;
  const issues = useMemo(() => getVisibleIssues(project.issues, flags), [project.issues, flags]);
  const defaultBranch = project.defaultBranch?.trim() || "master";
  const collaborators = project.collaborators ?? [];

  const [tab, setTab] = useState<RepoTab>("files");
  const [selectedPath, setSelectedPath] = useState<string>(() => pickDefaultRepoFile(files) ?? "");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set<string>());
  const [expandedIssues, setExpandedIssues] = useState<Set<number>>(() => new Set<number>());

  const fallbackPath = pickDefaultRepoFile(files) ?? "";
  const activePath = files.some((file) => file.path === selectedPath) ? selectedPath : fallbackPath;
  const activeFile = findRepoFile(files, activePath);
  const codeLines = activeFile ? toCodeLines(activeFile.content) : [];
  const activeDownloadFlag = activeFile?.downloadable ? repoFileDownloadFlag(activeFile) : null;
  const activeDownloaded = activeDownloadFlag !== null && flags?.[activeDownloadFlag] === true;

  const toggleFolder = (path: string): void => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleIssue = (id: number): void => {
    setExpandedIssues((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderFiles = (): ReactElement => {
    if (files.length === 0) {
      return <div className="xp-repo-empty">暂无文件</div>;
    }
    return (
      <div className="xp-repo-files">
        <aside className="xp-file-tree" aria-label="文件树">
          <div className="xp-file-tree-head" title={`默认分支：${defaultBranch}`}>
            <span className="xp-branch-pill">{defaultBranch}</span>
            <span>文件</span>
          </div>
          <ul className="xp-tree-list" role="tree" aria-label="仓库文件树">
            <TreeNodes
              nodes={tree}
              depth={0}
              activePath={activePath}
              collapsed={collapsed}
              onToggleFolder={toggleFolder}
              onSelectFile={setSelectedPath}
            />
          </ul>
        </aside>
        <section className="xp-code-viewer" aria-label="代码查看器">
          {activeFile ? (
            <>
              <div className="xp-code-pathbar">
                <span className="xp-code-path" title={activeFile.path}>
                  {activeFile.path}
                </span>
                <span className="xp-code-lang">{repoFileLanguage(activeFile)}</span>
                {activeFile.downloadable && activeDownloadFlag && (
                  <span className="xp-repo-download">
                    <button
                      type="button"
                      className="xp-btn xp-btn-small xp-btn-primary"
                      disabled={activeDownloaded || !onDownloadFile}
                      onClick={() => onDownloadFile?.(activeFile, activeDownloadFlag)}
                    >
                      {activeDownloaded ? "已下载" : (activeFile.downloadLabel ?? "下载")}
                    </button>
                    {activeDownloaded && (
                      <span className="xp-repo-download-hint">已保存到当前账户桌面</span>
                    )}
                  </span>
                )}
              </div>
              <div className="xp-code-scroll">
                {codeLines.length === 0 ? (
                  <pre className="xp-code-pre xp-code-empty">（空文件）</pre>
                ) : (
                  <pre className="xp-code-pre" aria-label={`${activeFile.path} 源代码`}>
                    {codeLines.map((line, index) => (
                      <span className="xp-code-line" key={index}>
                        <span className="xp-code-lineno" aria-hidden="true">
                          {index + 1}
                        </span>
                        <span className="xp-code-text">{line}</span>
                      </span>
                    ))}
                  </pre>
                )}
              </div>
            </>
          ) : (
            <div className="xp-repo-empty">请选择文件查看内容</div>
          )}
        </section>
      </div>
    );
  };

  const renderCommits = (): ReactElement => {
    if (displayCommits.length === 0) {
      return <div className="xp-repo-empty">暂无提交记录</div>;
    }
    return (
      <div className="xp-commit-list">
        <div className="xp-commit-summary">共 {displayCommits.length} 次提交</div>
        {chapterEnd?.branch && (
          <div className="xp-commit-branch-row">
            <span className="xp-branch-pill xp-branch-end" title="分支">
              {chapterEnd.branch}
            </span>
          </div>
        )}
        <ul className="xp-commit-items" aria-label="提交记录">
          {displayCommits.map((commit, index) => {
            const isChapterEndCommit = endCommit !== null && index === 0;
            return (
              <li
                key={`${commit.hash}-${index}`}
                className={`xp-commit-item ${isChapterEndCommit ? "is-new" : ""}`}
              >
                <span className="xp-commit-hash" title={commit.hash}>
                  {shortCommitHash(commit.hash) || "new"}
                </span>
                <span className="xp-commit-main">
                  <span className="xp-commit-msg">{commit.message}</span>
                  <span className="xp-commit-meta">
                    {commit.author}
                    <span aria-hidden="true"> · </span>
                    {commit.time}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  const renderIssues = (): ReactElement => {
    if (issues.length === 0) {
      return <div className="xp-repo-empty">暂无 Issues</div>;
    }
    return (
      <ul className="xp-issue-list" aria-label="Issues">
        {issues.map((issue, index) => {
          const status = normalizeIssueStatus(issue.status);
          const expanded = expandedIssues.has(issue.id);
          return (
            <li key={`${issue.id}-${index}`} className={`xp-issue-item is-${status}`}>
              <button
                type="button"
                className="xp-issue-row"
                aria-expanded={expanded}
                onClick={() => toggleIssue(issue.id)}
              >
                <span className={`xp-issue-status is-${status}`}>{status}</span>
                <span className="xp-issue-title">
                  <span className="xp-issue-id">#{issue.id}</span> {issue.title}
                </span>
                <span className="xp-issue-author">{issue.author}</span>
                <span className="xp-issue-caret" aria-hidden="true">
                  {expanded ? "▾" : "▸"}
                </span>
              </button>
              {expanded && (
                <div className="xp-issue-body">
                  {issue.time && <div className="xp-issue-time">{issue.time}</div>}
                  {issue.body ? (
                    <pre className="xp-issue-body-text">{issue.body}</pre>
                  ) : (
                    <span className="xp-issue-nobody">（无正文）</span>
                  )}
                  {issue.attachment && (
                    <IssueAttachmentBlock
                      issue={issue}
                      flags={flags}
                      onDownloadAttachment={onDownloadAttachment}
                    />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="xp-codehub-body xp-repo-page">
      <button type="button" className="xp-linkbtn" onClick={onBack}>
        ← 返回项目列表
      </button>

      <div className="xp-repo-head">
        <div className="xp-repo-title-row">
          <PixelIcon name="folder" size={20} />
          <h2 className="xp-repo-title">{project.name}</h2>
          {typeof project.stars === "number" && (
            <span className="xp-repo-stat" title="stars">
              ★ {project.stars}
            </span>
          )}
        </div>
        {project.description && project.description.trim().length > 0 && (
          <p className="xp-repo-about">{project.description}</p>
        )}
        <div className="xp-repo-meta-row">
          {project.language && (
            <span className="xp-repo-lang">
              <span className="xp-lang-dot" aria-hidden="true" />
              {project.language}
            </span>
          )}
          <span className="xp-branch-pill" title="默认分支">
            {defaultBranch}
          </span>
          {chapterEnd?.branch && (
            <span className="xp-branch-pill xp-branch-end" title="分支">
              分支：{chapterEnd.branch}
            </span>
          )}
          {project.updatedAt && <span className="xp-repo-updated">更新于 {project.updatedAt}</span>}
          {collaborators.length > 0 && (
            <span className="xp-repo-collab">协作者：{collaborators.join("、")}</span>
          )}
          {typeof project.forks === "number" && <span className="xp-repo-stat">Forks {project.forks}</span>}
          {typeof project.watchers === "number" && (
            <span className="xp-repo-stat">Watchers {project.watchers}</span>
          )}
        </div>
      </div>

      {beforeTabs}

      <div className="xp-repo-tabs" role="tablist" aria-label="仓库分区">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "files"}
          className={`xp-repo-tab ${tab === "files" ? "is-active" : ""}`}
          onClick={() => setTab("files")}
        >
          文件<span className="xp-repo-tab-count">{files.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "commits"}
          className={`xp-repo-tab ${tab === "commits" ? "is-active" : ""}`}
          onClick={() => setTab("commits")}
        >
          Commits<span className="xp-repo-tab-count">{displayCommits.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "issues"}
          className={`xp-repo-tab ${tab === "issues" ? "is-active" : ""}`}
          onClick={() => setTab("issues")}
        >
          Issues<span className="xp-repo-tab-count">{issues.length}</span>
        </button>
      </div>

      <div className="xp-repo-tabpanel" role="tabpanel">
        {tab === "files" && renderFiles()}
        {tab === "commits" && renderCommits()}
        {tab === "issues" && renderIssues()}
      </div>
    </div>
  );
}
