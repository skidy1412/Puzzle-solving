# 架构与接口契约（ARCHITECTURE）

- 版本: v1.0（M1 契约，冻结）
- 负责人: 总工程师
- 配套文档: `docs/CONSTRAINTS.md`（约束）、`docs/REQUIREMENTS.md`（需求）

> 本文件是前端与后端并行开发的唯一契约依据。任何字段/路径变更须由总工程师更新本文件并通知前后端，执行角色不得擅自修改。

---

## 1. 目录结构

```
解谜游戏/
├─ docs/                        # 需求、约束、架构文档（总工程师维护）
├─ content/                     # 谜题内容（含答案，仅后端读取；前端不得直接引用）
│  └─ chapters/
│     └─ chapter-01/
│        ├─ chapter.json        # 章节内容（schema 见第 4 节）
│        └─ assets/             # 图片/音频等素材，经后端 /content-assets/ 暴露
├─ client/                      # 前端（Vite + React + TS + Zustand）
│  ├─ src/
│  │  ├─ main.tsx / App.tsx     # 入口与顶层状态机
│  │  ├─ api/                   # 后端 API 封装（client.ts、types.ts）
│  │  ├─ state/                 # 游戏状态（Zustand store、存档同步）
│  │  ├─ system/                # BootScreen、LoginScreen、用户切换
│  │  ├─ desktop/               # Desktop、Taskbar、StartMenu、WindowManager、Icon
│  │  ├─ apps/                  # FileExplorer、TextViewer、ImageViewer、（后续邮件等）
│  │  ├─ components/            # 通用复古 UI（RetroWindow、RetroButton、Icon 等）
│  │  ├─ config/               # 前端配置（含 programmerMenu.ts 程序员菜单扩展点、audio.ts 音频配置）
│  │  ├─ styles/                # 全局 CSS、CSS 变量、复古主题
│  │  └─ assets/                # 前端内置素材（头像、壁纸、图标）
│  ├─ public/
│  │  └─ audio/
│  │     └─ bgm.mp3            # 背景音乐槽位（当前可不存在，用户后续提供；Vite 原样复制到根路径 /audio/bgm.mp3）
│  ├─ index.html
│  └─ vite.config.ts            # /api 与 /content-assets 代理到 :3001
├─ server/                      # 后端（Express + TS + node:sqlite）
│  ├─ src/
│  │  ├─ index.ts               # 入口：中间件、路由挂载、静态托管 client/dist
│  │  ├─ routes/                # health、players、chapters
│  │  ├─ services/              # contentService（加载+脱敏）、validateService（校验器）、playerService
│  │  ├─ db/                    # SQLite 初始化与访问
│  │  └─ types.ts               # 内容/校验器/状态类型
│  ├─ data/                     # 运行时生成 game.db（.gitignore）
│  └─ tsconfig.json
├─ package.json                 # npm workspaces + 根脚本
├─ .gitignore
└─ README.md
```

**归属**：`client/` 只允许前端工程师改；`server/` 与 `content/` 只允许后端工程师改；`docs/`、根 `package.json`、`.gitignore`、`README.md` 由总工程师拆分任务时指定归属，未指定则报告总工程师。建议：根 `package.json` + `.gitignore` 由后端工程师随 M1-B1 初始化（前端依赖写入 `client/package.json`，后端写入 `server/package.json`）。

---

## 2. 运行与脚本

- 根脚本（`package.json`）：`dev`（并行启动 server + client）、`build`（先 client 后 server）、`typecheck`、`test`、`start`（运行编译后的 server）。
- 端口：后端 `3001`；前端 dev `5173`，Vite 代理 `/api` 和 `/content-assets` → `http://localhost:3001`。
- 后端内容目录解析顺序：环境变量 `CONTENT_DIR` → `./content` → `../content`（相对 `process.cwd()`），启动时打印解析结果；找不到则启动报错。
- 生产模式：后端若发现 `../client/dist`（相对 `server/` 目录）存在，则静态托管该目录，非 `/api`、非 `/content-assets` 的 GET 请求回退到 `index.html`（SPA fallback）。
- 数据库：`server/data/game.db`，启动时自动创建目录与表。

---

## 3. API 契约（前缀 `/api`）

通用规则：
- 请求/响应均为 `application/json`（除静态资源）。
- 错误响应：HTTP 4xx/5xx + `{ "error": { "code": "ERROR_CODE", "message": "人类可读说明（中文）" } }`。
- 鉴权：Bearer Token，请求头 `Authorization: Bearer <token>`。
- 金额/时间：时间为 ISO 8601 字符串（UTC）。

### 3.1 `GET /api/health`
响应 `200`: `{ "status": "ok" }`

### 3.2 `POST /api/players`
创建匿名玩家。
- 请求体：无（或 `{}`）
- 响应 `201`:
```json
{ "playerId": "uuid-v4 字符串", "token": "随机不可猜测字符串（≥32 位十六进制）" }
```
- 服务端保存 `playerId` 与 `token`（建议存 token 的哈希或原文，均可；M1 不要求加密）。

### 3.3 `GET /api/players/:playerId/state`
读取玩家进度存档。需 `Authorization: Bearer <token>`。
- 响应 `200`:
```json
{ "state": { /* 见第 5 节 state schema，未存档过时为 null */ }, "updatedAt": "2026-12-19T12:00:00.000Z" }
```
- 错误：`401 UNAUTHORIZED`（缺少/错误 token）、`404 PLAYER_NOT_FOUND`。

### 3.4 `PUT /api/players/:playerId/state`
保存玩家进度存档。需 `Authorization: Bearer <token>`。
- 请求体：
```json
{ "state": { /* JSON 对象，≤ 256KB */ } }
```
- 规则：`state` 必须是 JSON 对象（非数组/null）；序列化后字节数 ≤ 256KB，否则 `400 INVALID_STATE`。整体覆盖写入。
- 响应 `200`: `{ "updatedAt": "ISO 时间" }`
- 错误：`400 INVALID_STATE` / `401 UNAUTHORIZED` / `404 PLAYER_NOT_FOUND`。

### 3.5 `GET /api/chapters`
章节列表（公开信息）。
- 响应 `200`:
```json
{ "chapters": [ { "id": "chapter-01", "title": "第一章：……", "description": "……", "order": 1 } ] }
```
按 `order` 升序。发现 `content/chapters/*/chapter.json` 加载；内容非法时启动/请求记录错误并跳过该章节（返回 500 前先保证合法章节可用；建议启动时校验并打印警告）。

### 3.6 `GET /api/chapters/:chapterId/content`
下发**脱敏后的**章节内容（见第 4 节 schema）。**必须移除所有 `puzzles[].answer` 字段**，不得包含任何其他答案/校验规则信息。
- 响应 `200`: 章节内容对象（脱敏后）。
- 错误：`404 CHAPTER_NOT_FOUND`。

### 3.7 `POST /api/chapters/:chapterId/validate`
校验谜题答案。
- 请求体：`{ "puzzleId": "pz-owner-password", "input": "玩家输入" }`
- 响应 `200`: `{ "success": true | false }`
- 错误：`400 INVALID_REQUEST`（puzzleId 缺失/非字符串、input 缺失/非字符串；input 允许空字符串但按错误处理）、`404 CHAPTER_NOT_FOUND`、`404 PUZZLE_NOT_FOUND`。
- 校验规则（在服务端执行）：
  - 对 input 与答案值先做 `trim()`（去除首尾空白）。
  - `exact`：`{ "type": "exact", "value": "..." }` — 区分大小写精确比较。
  - `ci-exact`：`{ "type": "ci-exact", "value": "..." }` — 转小写后比较。
  - `oneOf`：`{ "type": "oneOf", "values": ["a","b"], "ignoreCase": true }` — 命中任一值即成功；`ignoreCase` 默认 `true`。
  - `regex`：`{ "type": "regex", "pattern": "...", "flags": "i" }` — `new RegExp(pattern, flags).test(input)`。
- 服务端不得在响应或日志中回显答案。

### 3.8 静态素材 `GET /content-assets/:chapterId/*`
由后端静态托管 `content/chapters/<chapterId>/assets/` 目录（`express.static`）。URL 示例：`/content-assets/chapter-01/photo-1.png`。不存在的路径返回 404（不返回 SPA index.html）。

### 3.9 `POST /api/players/:playerId/clue-email`（发送现实邮箱隐藏线索，新增）
后端通过配置的 QQ 邮箱 SMTP 向玩家填写的真实邮箱发送第一章延续线索邮件。
- 鉴权：`Authorization: Bearer <token>`（同 state 接口）；`401 UNAUTHORIZED` / `404 PLAYER_NOT_FOUND`。
- 请求体：`{ "email": "玩家邮箱" }`（仅此字段；必须为字符串且符合基本邮箱格式 `^[^\s@]+@[^\s@]+\.[^\s@]+$`，长度 ≤ 254；否则 `400 INVALID_EMAIL`）。
- 前置条件：玩家已存档 state 中 `chapters["chapter-01"].flags.keyInfoFound === true`，否则 `403 KEY_INFO_NOT_FOUND`。
- 防重复（M2 更新：每章一次）：`clue_mail_log(player_id TEXT, chapter_id TEXT, sent_at TEXT NOT NULL, PRIMARY KEY(player_id, chapter_id))`，不存邮箱；同一玩家同一章只能成功发送一次，已发送过 → `409 CLUE_ALREADY_SENT`；第二章结束可再发第三章入口邮件（请求需指定 chapterId 或由章节上下文推断，实施时更新契约）。
- 邮件内容：来自 `chapter.json` 的 `clueEmail` 字段 `{ "subject": "...", "text": "..." }`（正文含 `http://codehub.internal`；具体文本见设计文档第 13 节模板）。
- SMTP 配置（环境变量；不得写入代码仓库；支持可选加载 `server/.env`，`.env` 加入 .gitignore，提供 `server/.env.example` 占位）：
  - `SMTP_HOST`（默认 `smtp.qq.com`）、`SMTP_PORT`（默认 `465`）、`SMTP_SECURE`（默认 `true`）、`SMTP_USER`（QQ 邮箱地址）、`SMTP_PASS`（QQ 邮箱 SMTP 授权码，不是 QQ 密码）、`MAIL_FROM`（可选，默认同 SMTP_USER）。
  - 未配置 `SMTP_USER`/`SMTP_PASS` → `503 MAIL_NOT_CONFIGURED`（不尝试发送、不记录任何敏感信息）。
- 响应：成功 `200 { "sent": true }`；发送失败 `502 MAIL_SEND_FAILED`（不返回 SMTP 原始错误细节）；错误格式仍为 `{ error: { code, message } }`。
- **隐私**：邮箱仅用于本次发信；不得写入数据库（仅 `clue_mail_log` 的 player_id/sent_at）、不写日志/控制台、不返回在响应中；发送完成后即丢弃。

### 3.10 `POST /api/agent/chat`（小黑猫 NPC 可选 LLM 代理，新增）
可选能力：配置了环境变量 `LLM_API_KEY`（以及可选 `LLM_BASE_URL`、`LLM_MODEL`）时，代理调用 OpenAI 兼容的 chat completions 接口生成黑猫回复；未配置或调用失败时前端静默降级为本地规则引擎。
- 请求体：`{ "message": "玩家输入（≤200字）", "context": { "chapterId": "chapter-01", "stage": "阶段标识", "solvedPuzzles": [...], "hintLevels": {...}, "wrongAttempts": 1, "hintsUsed": 0 }, "history": [ { "role": "user"|"assistant", "content": "..." } ] }`
  - `context` 仅允许上述非敏感进度摘要（可由前端组装）；**禁止**包含现实邮箱、记事本原文、答案明文等敏感/答案信息；后端对长度做限制（message ≤ 200、history ≤ 10 条且每条 ≤ 500 字）。
- 响应：
  - `200 { "reply": "黑猫回复文本", "source": "llm" }`
  - `503 { "error": { "code": "LLM_NOT_CONFIGURED", "message": "..." } }`（未配置）
  - `502 { "error": { "code": "LLM_FAILED", "message": "..." } }`（上游失败/超时/响应非法）
  - `400 INVALID_REQUEST`（body 非法/超长）
- 约束：系统提示词要求黑猫遵循人设（神秘小黑猫，周工留下给林工的助手，身份只埋线不点破）、不直接给出谜题答案、只给方向与引导、简短中文；上游请求超时（如 10~15s）；错误响应/日志不泄露 API key、不打印玩家消息内容；不需要玩家鉴权（纯对话代理，不读写玩家存档）；部署环境不配置 LLM 时该功能不使用，规则引擎始终可用。

---

## 4. 章节内容 schema（`chapter.json`）

```jsonc
{
  "schemaVersion": 1,
  "id": "chapter-01",              // 必须与目录名一致
  "title": "第一章：尘封的电脑",
  "description": "章节简介",
  "order": 1,

  "boot": {
    "lines": [
      { "text": "BIOS v4.51 ...", "delayMs": 400 },
      { "text": "Memory Test: 65536K OK", "delayMs": 300 }
    ]
    // 前端按顺序显示，每次只显示一行；必须玩家手动按 Enter 才推进到下一行（不自动定时推进、不可一键跳过剩余）；
    // 最后一行按 Enter 后进入登录界面；delayMs 仅作该行显示前短暂延迟/打字效果上限（缺省 300）
  },

  "accounts": [
    {
      "id": "guest",
      "displayName": "访客",
      "avatar": "guest",            // 前端内置头像 key（见 4.3）
      "isGuest": true,              // 免密账户
      "loginPuzzleId": null,        // 访客必须为 null
      "desktop": {
        "wallpaper": "classic-blue",// 前端内置壁纸 key（见 4.3）或 "/content-assets/..." 完整 URL
        "icons": ["note-1.txt"]     // 桌面图标顺序，元素为文件 id（必须属于该账户且 parentId 为 null）
      }
    },
    {
      "id": "owner",
      "displayName": "Owner",
      "avatar": "owner",
      "isGuest": false,
      "loginPuzzleId": "pz-owner-password",  // 非访客必须有，指向 puzzles[].id
      "desktop": { "wallpaper": "classic-teal", "icons": ["readme.txt", "photos", "wallpaper-src.png"] }
    }
  ],

  "files": [
    {
      "id": "note-1.txt",           // 章节内唯一字符串
      "accountId": "guest",         // 所属系统账户
      "parentId": null,             // null = 桌面（根）；否则为同账户文件夹的 id
      "type": "text",               // "folder" | "text" | "image"
      "name": "便签.txt",            // 显示名（含扩展名）
      "content": "文字内容……",       // type=text 必填
      "src": null,                  // type=image 必填，URL 形如 "/content-assets/chapter-01/x.png"
      "meta": {                     // 全部可选，用于属性显示
        "modifiedAt": "2002-03-14 09:21",
        "size": 128,
        "description": "属性备注"
      },
      "hidden": false,              // 预留，M1 不使用
      "lock": {                     // 可选：受密码保护的文本文件（M1：加密备忘录）
        "puzzleId": "pz-encrypted-memo",   // 打开时先弹密码框，POST /validate 通过后才显示 content
        "prompt": "请输入密码",
        "hint": "又和周工看比赛了啊"
      }
    },
    {
      "id": "photos",
      "accountId": "owner",
      "parentId": null,
      "type": "folder",
      "name": "照片",
      "meta": {}
    },
    {
      "id": "photo-1.png",
      "accountId": "owner",
      "parentId": "photos",
      "type": "image",
      "name": "旧照片.png",
      "src": "/content-assets/chapter-01/photo-1.png",
      "meta": { "description": "背面写着字" }
    }
  ],

  "puzzles": [
    {
      "id": "pz-owner-password",
      "title": "主账户登录密码",     // 可选，用于调试展示
      "answer": { "type": "ci-exact", "value": "答案" }  // 仅服务端：脱敏时整个 answer 字段被移除
    }
  ],

  "database": {     // M1：终端 MySQL 模拟的只读数据（随脱敏内容原样下发，不含答案校验规则）
    "name": "project_db",
    "databases": ["information_schema", "mysql", "project_db"],
    "tables": [
      {
        "name": "site_users",
        "columns": [
          { "name": "id", "type": "int" },
          { "name": "role", "type": "varchar(16)" },
          { "name": "username", "type": "varchar(64)" },
          { "name": "password", "type": "varchar(64)" },
          { "name": "note", "type": "varchar(255)" }
        ],
        "rows": [
          { "id": 1, "role": "admin", "username": "admin", "password": "hy_admin", "note": "网站管理员账号" },
          { "id": 2, "role": "zhouyi", "username": "zhouyi", "password": "oldtrafford", "note": "周工（周工）的账号" },
          { "id": 3, "role": "user", "username": "guest01", "password": "guest01", "note": "普通用户账号" }
        ]
      },
      {
        "name": "system_notes",
        "columns": [
          { "name": "id", "type": "int" },
          { "name": "key", "type": "varchar(64)" },
          { "name": "value", "type": "varchar(255)" }
        ],
        "rows": [
          { "id": 1, "key": "removed_module", "value": "sys — 日志归档模块，2003-10 从仓库移除" },
          { "id": 2, "key": "alert", "value": "检测到异常导出：有人尝试导出 2003-10 前的操作日志" },
          { "id": 3, "key": "owner_note", "value": "日志清理工作由项目组长直接负责" }
        ]
      }
    ]
  },

  "emails": [       // M1 启用：虚拟邮件客户端数据（按 mailbox 分区；不下发任何校验答案）
    {
      "id": "mail-lin-to-zhou",
      "mailbox": "lin_gong@dev-local.internal",   // 所属邮箱账户
      "folder": "sent",                            // "inbox" | "sent" | "draft"（草稿箱）
      "from": "林工 <lin_gong@dev-local.internal>",
      "to": "周工 <zhouyi@dev-local.internal>",
      "fromLabel": "林工", "toLabel": "周工",       // 界面显示名（可选）
      "subject": "这bug太难改了，顺便问下看球",
      "body": "……（正文见第一章解谜设计.md 7.3）",
      "time": "2003-02-15 23:12",
      "condition": null                            // 可选：显示条件（如 "flag:mailReplySent"），M1 可先全部显示
    }
  ],

  "websites": [     // M1 启用：模拟浏览器可访问的代码网站数据
    {
      "domain": "http://codehub.internal",
      "title": "CodeHub 内网代码托管",
      "accounts": [                                 // 前端按用户名匹配后调用对应 puzzle 校验
        { "username": "admin", "role": "admin", "puzzleId": "pz-site-admin-login", "displayName": "管理员" },
        { "username": "zhouyi", "role": "zhou", "puzzleId": "pz-site-zhou-login", "displayName": "周工" }
      ],
      "projects": [                                 // 管理员登录后可见：老林 3 个主要项目（真实仓库形态）
        {
          "id": "sys-audit",
          "name": "sys-audit 日志审计组件",
          "description": "内部日志归档与审计组件，2003-10 被要求下线",
          "collaborators": ["周工"],
          "language": "JavaScript",
          "defaultBranch": "master",
          "updatedAt": "2003-10-19 22:10",
          "stars": 4, "forks": 1, "watchers": 2,
          "files": [                                // path + language + content（真实 2003 风格源码；不含任何答案）
            { "path": "README.md", "language": "Markdown", "content": "……" },
            { "path": "src/index.js", "language": "JavaScript", "content": "……" },
            { "path": "src/archiver.js", "language": "JavaScript", "content": "……" },
            { "path": "src/filter.js", "language": "JavaScript", "content": "……" },
            { "path": "config/default.json", "language": "JSON", "content": "……" },
            { "path": "docs/CHANGELOG.md", "language": "Markdown", "content": "……" }
          ],
          "commits": [                              // 短 hash、作者、时间、提交信息
            { "hash": "9f3c2a1", "author": "林工", "message": "feat: batch archive old logs", "time": "2003-08-12 14:02" }
          ],
          "issues": [                               // Issues（可选）：编号/标题/作者/状态/正文
            { "id": 1, "title": "2003-09 之前的日志无法检索", "author": "周工", "status": "closed", "body": "……" }
          ]
        },
        { "id": "logviewer", "name": "logviewer 日志查看器", "description": "内部日志检索工具", "collaborators": [], "language": "JavaScript", "defaultBranch": "master", "updatedAt": "2003-09-28 16:40", "files": [], "commits": [], "issues": [] },
        { "id": "web-toolkit", "name": "web-toolkit 内部网页组件库", "description": "老式风格的后台 UI 组件", "collaborators": [], "language": "JavaScript", "defaultBranch": "master", "updatedAt": "2003-07-03 11:20", "files": [], "commits": [], "issues": [] }
      ],
      "zhouProjects": [                             // 周工账号登录后可见：个人项目，含一个被 DDoS 攻击的网站项目（同样含真实仓库字段)
        {
          "id": "football-live",
          "name": "football-live 球迷比分小站",
          "description": "周工的个人球迷比分小站",
          "underAttack": true,
          "collaborators": [],
          "language": "JavaScript",
          "defaultBranch": "master",
          "updatedAt": "2003-10-20 23:55",
          "stars": 2, "forks": 0, "watchers": 1,
          "files": [ /* README.md / index.html / js/scoreboard.js / data/matches.js / css/style.css 等 */ ],
          "commits": [ /* … */ ],
          "issues": [ /* … */ ]
        }
      ],
      "ddos": {                                     // 全屏 DDoS 攻击配置（摩斯密码）
        "morse": "... - --- .--.",                  // 摩斯码字符串（解出 STOP）
        "timeLimitSec": 60,                         // 倒计时秒数（超时/reset 可重试，无死局）
        "puzzleId": "pz-ddos-stop"                  // 停止密码校验谜题（答案 STOP，ci-exact）
      },
      "capture": {                                  // 抓包结果文件（flag:packetCaptured 时出现在当前系统账户桌面）
        "fileName": "capture.txt",
        "content": "<模拟 tcpdump 抓包日志：大量 SYN 噪声 + 唯一完整三次握手 + [P.] 负载含 mail:zhouyi@dev-local.internal / pass:matchday99，完整文本见待定内容草案.md 第3节>"
      },
      "zhouEmailInfo": {                            // 仅元信息；密码不得出现在任何下发内容中，只能靠解码 capture.txt 的十六进制负载获得
        "email": "zhouyi@dev-local.internal"
      }
    }
  ],

  "hints": [        // M1：渐进式提示（随脱敏内容下发；steps 不直接写答案明文）
    {
      "id": "hint-owner-password",
      "title": "林工的主账户密码",
      "steps": ["第一步思路", "第二步线索", "第三步方向"]
    }
  ],

  "clueEmail": {    // M1：现实邮箱隐藏线索邮件内容（后端发信使用；随内容下发也不含答案）
    "subject": "来自旧电脑的后续线索",
    "text": "……（正文见第一章解谜设计.md 第 13 节模板）"
  },

  "triggers": []    // 预留（M3）
}
```

### 4.1 脱敏规则（`GET .../content` 返回内容）
- 深拷贝章节对象，删除每个 `puzzles[i].answer` 字段（保留 `id`、`title`）。
- 响应中不得出现 "answer" 键、校验规则字段；不得额外下发内部文件路径。
- 其他字段原样返回。

### 4.2 内容校验建议（后端加载时）
- `id` 与目录名一致；`accounts` 至少 1 个；非访客账户的 `loginPuzzleId` 必须存在；`desktop.icons` 与文件 `parentId`/`accountId` 引用有效；`type=image` 的 `src` 非空；`puzzles[].id` 唯一且 `answer.type` 合法。非法内容打印明确错误日志并拒绝提供该章节。

### 4.3 前端内置 key（M1 最少提供，具体视觉由前端设计但 key 必须支持）
- 头像 `avatar`：`guest`、`owner`、`admin`（前端至少支持这三个 key，配像素风头像；未知 key 回退 `guest` 样式）。
- 壁纸 `wallpaper`：`classic-blue`、`classic-teal`、`classic-gray`（至少三个 CSS/SVG 壁纸；`/` 或 `http` 开头则按 URL 渲染）。

### 4.4 M1 示例内容
后端工程师在 `content/chapters/chapter-01/` 提供一份可玩的示例内容，包含：开机线索 → 访客桌面（含至少 1 个文本文件线索、1 个图片文件线索）→ 主账户密码（可由线索直接推出）→ 登录后主账户桌面（含至少 1 个文件夹、1 个文本、1 张图片）。示例素材需原创（可用 SVG/程序生成 PNG）。

---

## 5. 玩家进度 state schema

后端对 `state` 只做 JSON 对象与大小校验，不解析业务字段；业务结构由前端维护，但须遵守以下版本化结构（便于后续扩展）：

```jsonc
{
  "schemaVersion": 1,
  "currentChapterId": "chapter-01",
  "settings": {
    "volume": 0.8,                  // 0~1，背景音乐音量（默认 0.5）
    "muted": false                  // 是否静音（默认 false）
  },
  "chapters": {
    "chapter-01": {
      "unlockedAccounts": ["guest"],  // 已解锁的系统账户 id（访客账户初始即解锁）
      "solvedPuzzles": [],            // 已通过校验的 puzzleId 列表
      "currentAccountId": null,       // 当前登录的系统账户 id，未登录为 null
      "readEmails": [],               // 预留
      "flags": {},                    // 各玩法 flag 与 hintLevels 提示进度
      "notes": "",                    // M1 启用：玩家记事本内容
      "stats": {                      // M1 启用：用于最终结局与成就值统计（旧存档缺失时按 0 处理）
        "wrongAttempts": 0,           // 谜题校验失败/无效提交次数（见第一章解谜设计 8C.1）
        "hintsUsed": 0                // 已揭示的提示步骤数（每点一次【显示下一条】+1）
      }
    }
  }
}
```

### 5.1 前端进度规则
- 首次进入（无 `playerId`/`token` 或本地无记录）：`POST /api/players` 获取并存入 `localStorage`（key 建议 `puzzle-computer:player`）；随后 `GET .../state`；若 `state` 为 `null` 则初始化 state（当前章节取章节列表第一个，`unlockedAccounts` = 该章所有 `isGuest` 账户，`currentAccountId = null`）并保存。
- 登录校验：输入 `loginPuzzleId` 对应的密码 → `POST .../validate` → `success=true` 时把账户加入 `unlockedAccounts`（`solvedPuzzles` 加入对应 puzzleId），并触发一次 `PUT .../state`。不再重复校验已解锁账户的密码（直接进入）。
- 登录失败：登录界面显示明确但不泄露答案的错误反馈（如“密码错误”+ 抖动动画），不写入解锁状态。
- 自动存档：状态变更后防抖（约 500ms）或关键节点立即 `PUT .../state`；保存失败给出非阻塞提示（如“进度保存失败”），不崩溃。
- 重置进度：设置/开始菜单中“重置进度”，二次确认后把 state 重置为初始态并 `PUT .../state` 覆盖（含清空 `stats` 统计）。
- 统计（M1 新增）：章节状态 `stats.wrongAttempts` / `stats.hintsUsed` 按 `第一章解谜设计.md` 8C 规则累计并随存档保存；刷新恢复；重置清零；旧存档缺 stats 时默认 0。后端对 state 仍为透明 JSON（仅校验对象与大小）。
- 刷新恢复：刷新后按 state 恢复：若 `currentAccountId` 存在则直接进入对应桌面？**M1 约定**：刷新后先显示开机画面/登录界面？——**契约规定**：若 `state.chapters[currentChapterId].currentAccountId` 非空且该账户仍在 `unlockedAccounts` 中，则跳过开机与登录直接恢复到该账户桌面；否则走开机 → 登录界面。注销/切换用户后 `currentAccountId` 置 `null` 并保存，回到登录界面。

---

## 6. M1 前端页面/交互约定

- 顶层状态机：`boot`（开机画面）→ `login`（账户选择 + 密码输入，含免密访客直接进入）→ `desktop`（桌面）；注销/切换用户回 `login`。
- 桌面：壁纸；桌面图标（来自账户 `desktop.icons`，双击打开；文件夹打开文件管理器，文本打开文本查看器，图片打开图片查看器）；底部任务栏（开始菜单按钮显示应用列表/重置进度/注销/切换用户；运行窗口按钮；时钟）。
- 窗口管理器：拖动（标题栏）、最小化、最大化/还原、关闭、点击聚焦置顶；多窗口可同时存在。
- 文件管理器：展示当前账户文件（`parentId === null` 为根“桌面”）；可进入文件夹、返回上级、打开文件；显示名称/大小/修改时间列可选；不显示其他账户文件与其他章节文件。
- 文本查看器：等宽/复古字体、可滚动；显示文件名。
- 图片查看器：等比适配显示、可缩放/旋转（基础即可）；显示文件名与 `meta.description`（若有）。
- 登录界面：账户列表（头像 + 显示名）；已解锁账户点击直接进入；未解锁账户点击后输入密码（密码框 `type=password`）；访客账户（`isGuest`）无密码直接进入。
- 复古视觉：窗口/按钮/输入框像素立体边框、任务栏、系统字体、像素头像与图标；具体 CSS 由前端设计，需风格统一。
- 错误处理：API 不可用时给出可见错误提示（如登录界面提示“无法连接服务器”），并提供重试；不白屏。
- 响应式：≥1024px 宽桌面浏览器完整可用；更大屏桌面区居中或拉伸适配；不做移动端。

### 6.1 源码线索槽位（PZ-12，M1 必须预留）

- **用途**：给“需要查看源代码才能发现”的谜题线索/答案预留固定位置；M1 占位内容为 `hello world`，后续谜题与最终内容由用户确定（用户明确要求先留空）。
- **权威槽位 1（页面源代码可见，构建后必须保留）**：`client/index.html` 最前面，`<!DOCTYPE html>` 之后、`<html>` 之前，使用 HTML 注释，格式固定：
  ```html
  <!DOCTYPE html>
  <!-- ============================================================
       [SOURCE_CLUE_SLOT:chapter-01] 源码线索占位（不显示在界面上，供查看源代码发现）
       hello world
       ============================================================ -->
  <html lang="zh-CN">
  ```
  - 该注释必须保留在 Vite 开发服务与 `npm run build` 产物 `client/dist/index.html` 中（前端不得配置移除 HTML 注释的插件；构建后需人工验证 `dist/index.html` 开头仍包含该注释）。
- **槽位 2（源码文件最前面）**：`client/src/main.tsx` 第 1 行放置内容一致的注释占位（`// [SOURCE_CLUE_SLOT:chapter-01] 源码线索占位：hello world`），便于查看源码；构建压缩可能移除该注释，可接受，页面源代码以槽位 1 为准。
- **禁止**：不得在界面上渲染该内容（不得放入 DOM 文本、`display:none` 元素、title、meta、console.log 输出等）；不得用 JS 读取注释再展示/提交；不得把该槽位内容与真实校验逻辑硬编码绑定——校验仍由后端 `puzzles[].answer` 完成（后续用户确定谜题时，由后端在 `content/` 中把对应答案配置为 `hello world` 或替代值）。
- 两处槽位的标记与内容以后由用户/总工程师按同一格式替换。

### 6.2 程序员菜单（DEV-05，M1 预留空位）

- **用途**：给程序员玩家的菜单入口预留位置，具体菜单项与功能由用户后续确定。
- **UI 占位**：开始菜单中预留一个“程序员工具”分组/子菜单；M1 在其中展示一个占位项（如“（待定）”，禁用态或点击后显示“待实现”提示均可，不得报错），不要求实现任何实际功能。
- **扩展点**：新增 `client/src/config/programmerMenu.ts`，导出类型化的菜单项数组，例如：
  ```ts
  export interface ProgrammerMenuItem {
    id: string;
    label: string;
    enabled: boolean;
    action?: () => void; // 或字符串 action id，由菜单组件分发
  }
  export const programmerMenuItems: ProgrammerMenuItem[] = [
    { id: "placeholder", label: "（待定）", enabled: false },
  ];
  ```
  开始菜单从该配置渲染“程序员工具”分组；后续新增程序员菜单项只需在此配置或改为读取下发数据。
- 仓库根/`client/` 可预留空目录或空配置，但 M1 不得实现未经用户确认的程序员功能（如跳关/查看答案/调试面板）。

### 6.3 背景音乐（SET-01，M1 实现播放与开关，素材后补）

- **音频槽位**：`client/public/audio/bgm.mp3`（Vite 原样复制，运行时 URL 为 `/audio/bgm.mp3`；开发与 `npm run build` 后均有效）。M1 仓库中可没有该文件（用户后续提供）；不得用报错/弹窗/阻断界面来响应文件缺失。
- **配置**：`client/src/config/audio.ts`，例如 `export const bgmConfig = { src: "/audio/bgm.mp3", loop: true, defaultVolume: 0.5 };`。后续换曲/扩展多曲时只改这里的配置与素材文件。
- **文件缺失时避免 404 的机制**：`client/vite.config.ts` 在 dev/build 时检测 `client/public/audio/bgm.mp3` 是否存在，并通过 `define` 注入布尔常量（如 `__BGM_AVAILABLE__`）；为 `false` 时前端不创建/不请求音频元素（控制台无 404），但仍完整渲染音量图标与面板并保存设置。用户后续放入 `bgm.mp3` 并重启 dev / 重新 build 后自动开始生效，无需改代码。
- **播放行为**：
  - 单例 `HTMLAudioElement`，`loop = true`；覆盖解谜全流程（开机画面、登录界面、桌面），切换界面/账户/章节不重启音频（除非曲目配置变化）。
  - 遵守浏览器自动播放限制：首次用户交互（`pointerdown` 或 `keydown`，任选其一即可，只绑一次）后尝试 `play()`；`play()` 被拒绝或音频加载失败（404/解码错误）时静默处理并标记不可用，不重试骚扰、不 console.error、不影响任何功能。
  - 音量来自 `state.settings.volume`（0~1，默认 0.5）；`state.settings.muted`（默认 false）为 true 时实时静音（`audio.muted = true` 或音量置 0，恢复时还原）；修改设置时同步更新音频并防抖保存状态。
  - 页面不可见/切后台时可暂停并在可见时恢复（可选，音量与静音状态不得错乱）。
- **UI 控制**：任务栏系统托盘增加扬声器图标按钮（图标区分静音/非静音状态）；点击弹出小型音量面板：静音开关 + 音量滑块（0~100%）。面板打开/关闭不触发新窗口，不阻塞桌面；设置写入 `state.settings` 并随存档保存，刷新后恢复。
- **音频文件缺失时的验收**：图标与面板仍可用，设置仍可保存与恢复；控制台无 404 相关报错（实现上应先探测或忽略加载失败，避免产生未捕获错误）。可在本地临时放入任意音频文件验证循环播放。

### 6.4 M1 模拟应用：终端（MySQL）、虚拟邮件客户端、浏览器（代码网站）

> 逐项内容与文案以 `docs/第一章解谜设计.md` 第 4.4、7、8、8A 节为准；此处只定契约要点。

- **入口**：开始菜单程序列表固定包含「终端」「虚拟邮件客户端」「浏览器」「记事本」；开始菜单还提供「重新启动」（仅重播开机画面，不重置进度）与「程序员工具」（占位）；小黑猫 NPC 常驻桌面（不在开始菜单）。
- **终端**（`client/src/apps/Terminal.tsx` 或同级模块）：
  - 纯前端模拟命令行，**禁止**调用真实 shell/子进程/eval/网络数据库连接。
  - shell（`C:\>`）M1 支持 `help`、`cls`/`clear`、`mysql -u <user> -p`；其他输入输出“不是内部或外部命令”提示。
  - `mysql` 登录：收集用户名与密码后，以 `input = "${username}:${password}"` 调用 `POST /api/chapters/chapter-01/validate`（`puzzleId: "pz-mysql-login"`）；成功进入 `mysql>` 并写 `flags.mysqlLoggedIn = true`；失败输出统一的 Access denied 提示，不泄露账号/密码片段。
  - `mysql>` 只读查询：支持 `SHOW DATABASES;`、`USE <db>;`、`SHOW TABLES;`、`DESCRIBE <表>;`、`SELECT * FROM <表>;`、`SELECT col1, col2 FROM <表>;`、`exit`/`quit`、`help`；写操作拒绝并提示 read-only；数据来自下发内容的 `database` 字段（不得硬编码账号密码）。具体输出格式按 `第一章解谜设计.md` 8.4 节。
- **虚拟邮件客户端**（`client/src/apps/MailClient.tsx` 或同级模块）：
  - 前端模拟窗口，邮件按 `chapter.json` 的 `emails` 字段渲染（不再硬编码邮件内容），按 `mailbox` 区分林工邮箱与周工邮箱。
  - 登录（已更新）：登录页为**空白的邮箱地址输入框 + 密码输入框**，不预填、不列账号/下拉提示；玩家须自行从线索找到两个邮箱地址（`lin_gong@dev-local.internal` 来自邮箱配置笔记；`zhouyi@dev-local.internal` 来自 `capture.txt` 负载）。前端按输入地址匹配 `content.emails` 中的 mailbox：匹配 lin → `validate` `pz-mail-login`（`input = "<密码>"`），成功写 `flags.mailBoxOpened = true`；匹配 zhou → `validate` `pz-zhou-mail-login`，成功写 `flags.zhouMailOpened = true`；地址不匹配或密码错误统一提示「邮箱地址或密码错误」。
  - 多邮箱自由切换：每个邮箱首次登录后记录已登录状态；邮箱界面顶部提供「切换邮箱」：目标邮箱已登录过则直接切换（无需再输地址密码）；未登录过则进入登录页要求输入该邮箱地址+密码；两个邮箱都登录后可自由来回切换；「退出当前邮箱」仅回登录页不注销已登录记录；刷新后按 flags 恢复已登录邮箱。
  - 邮件回复：收件人/主题固定只读，正文作为 `input` 调用 `validate`（`puzzleId: "pz-mail-send"`）；成功后写 `flags.mailReplySent = true` 与 `flags.siteDomainUnlocked = true`，收件箱显示含网站域名的回信（回信为 `emails` 中带 `condition: "flag:mailReplySent"` 的条目或等价的客户端条件渲染）。
  - 周工邮箱登录：`puzzleId: "pz-zhou-mail-login"`，成功写 `flags.zhouMailOpened = true`；读到关键邮件写 `flags.keyInfoFound = true`。
  - 现实邮箱表单（已更新：后端自动发信）：仅当 `flags.keyInfoFound === true` 后可显示；前端正则校验后调用 `POST /api/players/:playerId/clue-email`（body 仅 `{ email }`，带 Bearer token）；发送中禁用按钮防重复；成功 → 写 `flags.mailFormFilled = true` 并显示已发送弹窗/已完成态；失败按错误码提示并保留输入可重试（不写 flag）。邮箱仅用于本次请求，**禁止**写入 state/localStorage/sessionStorage/console，后端不得入库或写日志（仅 `clue_mail_log` 记录 player_id/sent_at）。
- **浏览器**（`client/src/apps/Browser.tsx` 或同级模块）：纯前端模拟浏览器，**不发起任何真实网络请求**；仅识别 `websites[0].domain`（需 `flags.siteDomainUnlocked === true`），其余地址显示「无法访问此网站」。网站登录：按 `websites[0].accounts` 的 `username` 匹配 → 以 `input = "${username}:${password}"` 调用该账号的 `puzzleId`（`pz-site-admin-login` / `pz-site-zhou-login`）→ 成功写对应 flags 并展示项目列表（管理员：老林 3 个项目）或周工项目列表（周工）。
  - **仓库视图（已更新：更真实）**：管理员登录后点击 `projects` 项目、或周工登录后（攻击已停止时）查看 `zhouProjects` 项目 → 展示真实仓库页面：仓库头部（名称/简介/语言/分支/更新时间/协作者/统计）、文件树 + 代码查看器（带行号等宽显示 `files[].content`，README 可默认展示）、Commits 列表、Issues 列表（`files`/`commits`/`issues` 均来自 content，空数组时显示空态，不报错）。
  - 周工账号打开其 `underAttack: true` 的网站项目（`football-live`）→ 立即触发**全屏 DDoS 攻击**（`flags.ddosTriggered = true` 持久化；只要 `ddosTriggered && !ddosStopped`，应用刷新/恢复时也直接全屏显示攻击界面）。攻击界面：`position: fixed; inset: 0` 覆盖全视口且层级高于窗口/任务栏/弹窗，无关闭/取消按钮；尝试 `requestFullscreen()`（失败静默降级）；Esc/点击遮罩/切窗均无效；显示飙升请求数、倒计时（`websites[0].ddos.timeLimitSec`，默认 60s，归零或输错后重置）、循环闪烁信号灯与摩斯码字符串 `websites[0].ddos.morse`；输入框提交时以 `input = 输入内容` 调 `validate`（`puzzleId: websites[0].ddos.puzzleId` 即 `pz-ddos-stop`，答案 `STOP`）。成功 → 显示“攻击已停止”约 1.5s → 解除全屏、写 `flags.ddosStopped = true` 并保存 → 回到 `football-live` 项目页（“攻击已停止”+【抓包】按钮）；失败/超时 → 警报加剧、重置倒计时、可无限重试。点击【抓包】→ 进度动画 → `flags.packetCaptured = true`，**当前登录系统账户的桌面**动态出现 `websites[0].capture.fileName`（内容取 `websites[0].capture.content`）；打开 `capture.txt` 后玩家自行从握手包/负载中读出邮箱信息（不设单独校验输入，无 `pz-capture-handshake` 谜题）。
- **文件属性与彩蛋展示**：文件列表与图片查看器**默认不展示 `meta.modifiedAt`**；提供「属性」入口（文件右键菜单或工具栏【属性】）弹窗展示名称/类型/大小/修改时间/描述，时间戳彩蛋只能通过属性查看。
- **广告文案隐晦化**：中奖弹窗只显示兑奖码 `797-2003-546`，不得出现“按键手机/九宫格/数字键对应字母”等提示；`广告单页.txt` 正文 5 行首字藏头「小心项目组」不高亮；桌面 ASCII 彩蛋文件名为 `banner.txt`（不是“彩蛋”）。
- **加密文件（`lock`）**：文件带 `lock` 时，打开前先弹出密码框（显示 `prompt` 与 `hint`），`input = "<密码>"` 调用 `lock.puzzleId`；成功才渲染文件内容并写 `flags.encryptedMemoUnlocked = true`；失败提示密码错误，不泄露内容与答案。
- **内容数据**：`content/chapters/chapter-01/chapter.json` 的 `puzzles` 至少包含 `pz-owner-password`、`pz-encrypted-memo`、`pz-mysql-login`、`pz-mail-login`、`pz-mail-send`、`pz-site-admin-login`、`pz-site-zhou-login`、`pz-zhou-mail-login`、`pz-ddos-stop`（答案见设计文档）；`emails`、`websites`（含 `ddos` 配置）、`database`、`hints`、`clueEmail` 按第 4 节 schema 提供（已确认取值：网站/密码见设计文档 5、8.4、8A 节）；`puzzles` 与 `database`/`websites`/`emails` 中的账号密码必须保持一致。
- **脱敏范围**：仅移除 `puzzles[].answer`；`database`、`emails`、`websites`、`hints` 数据属于玩法内容，原样下发（其中不得包含任何答案/校验规则；`websites[0].accounts` 只放用户名与 puzzleId，不放密码；`hints[].steps` 不直接写答案明文）。

### 6.5 小黑猫 NPC 与记事本（M1 改版）

- **小黑猫常驻 NPC agent**（agent 专属模块放 `client/src/agent/`；可包含后端 `server/src/agent/` 路由/服务，见 3.10）：
  - 桌面登录后常驻右下角像素黑猫（原创 SVG/CSS），可拖动、可收起为小猫头；点击展开对话气泡/面板；boot/login 不显示；全屏 DDoS 覆盖层在其之上（遮住属正常）；刷新/重新登录仍在。
  - 只读读取 state（`flags`/`solvedPuzzles`/`hintLevels`/`stats`/当前账户与界面等）做进度感知与主动对话（首次问候、关键节点点评、连续出错/久未进展时主动询问是否要提示——主动询问不计数）。
  - 快捷按钮（给点提示 / 我该做什么 / 聊聊这台电脑）+ 自由输入（≤200字；纯文本显示）；提示基于 `chapter.json.hints` 逐级揭示（不直接给答案），通过既有 `revealHint` 写 `flags.hintLevels` 并使 `stats.hintsUsed +1`；打开/关闭面板、阶段指引、闲聊不计数。
  - 规则引擎离线默认可用；可选 LLM 走 `POST /api/agent/chat`（3.10），未配置/失败/超时静默降级为规则回复；不得发送现实邮箱/记事本原文/答案。
  - 人设：神秘小黑猫（周工留下给林工的助手，身份只埋线让玩家推测，不明说）。
  - 原开始菜单「提示」应用移除（`HintPanel` 不再作为应用入口；`revealHint` store 动作保留给黑猫调用）。
- **记事本应用**（`client/src/apps/Notepad.tsx` 或同级模块）：开始菜单「记事本」→ 复古记事本窗口（textarea）；内容防抖 ~500ms 保存到 `state.chapters["chapter-01"].notes`，刷新后恢复；重置进度时清空；不参与任何校验。
- **记事本应用**（`client/src/apps/Notepad.tsx` 或同级模块）：开始菜单「记事本」→ 复古记事本窗口（textarea）；内容防抖 ~500ms 保存到 `state.chapters["chapter-01"].notes`，刷新后恢复；重置进度时清空；不参与任何校验。
- **开始菜单程序列表**：终端、虚拟邮件客户端、浏览器、记事本、程序员工具（占位）、重新启动（原「提示」入口已移除，提示由常驻小黑猫 NPC 提供）。

---

## 7. 测试与验收命令（M1）

- 根目录：`npm install` 一次安装全部 workspace 依赖。
- 开发：`npm run dev`（后端 :3001 + 前端 :5173）。
- 类型检查：`npm run typecheck`。
- 单元测试：`npm test`（前端至少覆盖状态初始化/合并逻辑；后端至少覆盖校验器 4 种类型与脱敏函数）。
- 构建：`npm run build`；`npm start` 后访问 `http://localhost:3001` 应可打开整个游戏（生产托管）。

---

## 8. M2 契约（第二章《我在楼下》+ 多章节 + 2026 插曲；2026-12-20）

> 本章新增字段全部为**可选扩展**，第一章内容保持兼容。内容依据：`第二章内容整理.md`（v1.0）、`第二章文案草案.md`（v1.0）。所有答案只存服务端 `puzzles[].answer`；`我在楼下` 仅允许出现在 `webSearch.pages[].sourceHtml` 的注释中（源码线索设计例外）；`记忆` 前端用乱码文件名实时转码计算，内容中不得出现 `resultName`；`matchday99` 不得在第二章任何下发内容中出现。

### 8.1 多章节生命周期与 state

- `state.currentChapterId` 默认 `"chapter-01"`；`state.chapters[chapterId]` 结构沿用第 5 节不变（`unlockedAccounts / solvedPuzzles / currentAccountId / readEmails / flags / notes / stats`）。新增章节的 `stats` 同样 `{ wrongAttempts, hintsUsed }`，缺省按 0（服务端 stateValidator 已容忍未知字段与缺失）。
- 启动（bootstrap）：`GET /api/chapters` 取列表；`GET /api/players/:id/state` 取存档；按 `state.currentChapterId`（非法/缺失时回退 `chapter-01`）`GET /api/chapters/:chapterId/content` 并渲染。
- 切换章节 `switchChapter(id)`：校验目标章节在列表中；加载目标内容；`state.currentChapterId = id`（无该章 state 时创建空 state）；立即保存；播放目标章节 `boot`（`boot` 结束逻辑见 8.1.1）。可随时切回 `chapter-01`；切到未解锁章节（非 chapter-01 且 `state.chapters[id]` 不存在且非当前）禁止。开始菜单新增「章节切换」子菜单（列出章节列表；未解锁章节置灰“尚未解锁”）。
- 重置：
  - `resetCurrentChapter()`：仅把 `state.chapters[currentChapterId]` 重置为空 chapters state，保留其他章节与 settings，`currentChapterId` 不变；重新进入当前章节的 boot（并重置 black-cat agent 会话，复用现有 reset 钩子）。
  - `resetAllProgress()`：整份 state 重置为初始（`currentChapterId="chapter-01"`，仅保留 settings），删除/忽略其他章节 state；进入第一章 boot。
  - `ConfirmResetDialog` 提供两个选项：「重置当前章节」「重置全部章节」。
- 休眠/切章时：各章会话态（terminalSession/mailSession/browserSession 等）清空或按现有 reset 逻辑处理，不跨章泄漏。

#### 8.1.1 自动登录（免密单账户，第二章）

- `accounts[].autoLogin === true`：boot 最后一行按 Enter 后**跳过登录界面**直接进入该账户桌面（并写入 `unlockedAccounts` 含该账户、`currentAccountId` 为该账户）。第二章唯一账户 `zhouyi` 使用此字段。
- 无 `autoLogin` 的章节（第一章）行为不变：boot → 登录界面。

### 8.2 第一章 → 第二章衔接（content/chapter-01 增量）

- `websites[].projects[]/zhouProjects[].issues[]` 扩展：
  ```jsonc
  { "id": 7, "title": "这台机器我先放这儿了", "author": "zhouyi", "status": "open",
    "condition": "flag:mailFormFilled",          // 复用现有 issue/email 的条件语法；满足才可见
    "body": "东西在附件里。别用公司电脑打开。\n——如果有一天有人读到这里，说明我还没能回来。",
    "attachment": { "name": "wk_backup.img", "sizeLabel": "4.7 MB", "grantsFile": "wk_backup.img", "flag": "wkBackupDownloaded" } }
  ```
  - 条件不满足时不显示该 Issue；满足后显示并可点击下载。
  - 点击附件：写 `flags[attachment.flag||("downloaded:"+name)] = true`（立即保存），当前登录账户桌面出现动态文件（复用 `capture.txt` 的动态桌面文件机制，`files[]` 中该文件带 `showIf: { "flag": "wkBackupDownloaded" }` 或等同机制）。
- 第一章顶层新增可选 `hackerConsole`：
  ```jsonc
  { "fileId": "wk_backup.img", "title": "黑客控制台 v0.3", "targetLabel": "周工的旧笔记本镜像",
    "timeLimitSec": 45,           // 每阶段倒计时（可重试）
    "successText": "已接管 zhouyi-laptop", "mountText": "正在挂载 wk_backup.img … 100%",
    "enterChapterId": "chapter-02", "flag": "hackCompleted" }
  ```
  - 双击桌面 `wk_backup.img` 打开「黑客控制台」全屏/模态模拟小游戏：三阶段（① 端口扫描：倒计时内点亮全部开放端口；② 防火墙：点击匹配的同源代码端口对，避开红色蜜罐，错点扣时间；③ 会话注入：输入本局随机生成的短码）。全程纯前端模拟、无真实网络/命令；失败/超时仅提示并可重试，不写 flag、不计入 `wrongAttempts`。
  - 成功：`flags.hackCompleted=true` + `flags.imageMounted=true`（立即保存）→ 播放 `mountText` 进度 → 若 `state.chapters["chapter-02"]` 不存在则创建空 state → `switchChapter("chapter-02")`。
  - 已 `hackCompleted` 后再双击 `wk_backup.img`：显示“已接管”并提供【进入第二章】按钮（可重复进入第二章）。

### 8.3 第二章内容 schema 扩展（`chapter-02/chapter.json`）

在现有 schema 基础上新增以下可选字段（未列出者沿用第 4 节）：

#### 8.3.1 `scenes`（场景；第二章必填）

```jsonc
"scenes": [
  { "id": "zhou", "label": "周工的笔记本", "taskbarLabel": "2003 · 周工的笔记本",
    "wallpaper": "pitch-old",              // 内置 key 或 /content-assets/... URL（前端需新增 pitch-old、terminal-2026 内置壁纸，未知 key 回退）
    "icons": ["backup", "cat-exe", "recycle-bin", "work-doc", "company-docs", "duty-table.xls", "keys.txt", "handover.part2", "handover.part1", "roster.md", "jump-pc-reenter", "mail"],
    "clock": { "mode": "fixed", "text": "2003-11-02 03:12" } },
  { "id": "2026", "label": "2026 · 你的电脑", "taskbarLabel": "2026 · 你的电脑",
    "wallpaper": "terminal-2026",
    "icons": ["browser-2026", "jump-pc", "return-exe"],
    "clock": { "mode": "real" } }
]
```
- 场景按数组顺序，第一个为默认场景。`account.desktop` 在有 `scenes` 时可忽略。
- `flags.activeScene`（字符串，默认第一个场景 id）记录当前场景，刷新按此恢复；`flags.on2026 === true` 与 `activeScene === "2026"` 同步维护。
- `scenes[].icons` 元素：特殊内置图标 id 或 `files[].id`（文件归属由 `files[]` 决定）。内置特殊图标：
  - `"recycle-bin"`：回收站（渲染 `files[]` 中 `parentId === "recycle-bin"` 的已删除文件；支持右键“还原”）。
  - `"browser-2026"`：打开 Browser（2026 旧闻检索，见 8.3.6）。
  - `"jump-pc"` / `"jump-pc-reenter"`：见 8.3.7（前者在 2026 场景，后者在周工场景且 `showIf flag:returnedToZhou`）。
  - `"mail"`：打开邮件客户端（见 8.3.9）。
- `files[].scene`：`"zhou"`（默认）| `"2026"`。`files[].parentId`: `null`=场景桌面；`"recycle-bin"`=回收站；其他=某文件夹 id。
- `files[].showIf`：`{ "flag": "flagName", "equals": true }`（`equals` 默认 `true`）；条件不满足时该文件/图标不显示、不可交互。可见性由前端根据当前章 `flags`/`solvedPuzzles` 实时计算。压缩包释放、下载文件、回程程序等均用 `showIf` 控制，**不要求**动态修改 icons。
- 属性/文件类型 `files[].type` 扩展：`"folder" | "text" | "image" | "archive" | "program" | "worksheet"`：
  - `archive`：`archive: { "puzzleId": "pz2-zip-password", "prompt": "请输入解压密码。", "hint": "我用什么记住每一场比赛。", "wrongText": "密码不正确。", "successText": "解压成功。", "flag": "zipOpened" }`；解压成功写 `flags.zipOpened=true`，被释放文件以 `showIf: {"flag":"zipOpened"}` 显示。
  - `worksheet`：`worksheet: { "puzzleId": "pz2-duty-table", "puzzleTitle": "算出 10-21 的值班人", "promptLabel": "请填写 10-21 当天的值班人：", "wrongText": "不对。从 10-01 按顺序一天一天数下去，周末不算。", "solvedFlag": "dutySolved", "unlockedContent": "（校验通过后追加显示的批注文本）", "glitchTrigger": true }`；`unlockedContent` 只在 `solvedPuzzles` 含 `puzzleId`（或 `flags[solvedFlag]`）后渲染；`glitchTrigger: true` 时校验成功显示批注后触发 8.3.5 故障。
  - `program`：`programId: "white-cat" | "return-exe"`（分别打开白猫窗口 / 触发回程流程）。
  - 回收站内待还原文件：`parentId: "recycle-bin"` 且带 `restore`：`restore: { "puzzleId": "pz2-recycle-name", "encodingTool": { "title": "编码转换小工具", "description": "检测到文件名使用了其他编码。请选择预览：", "sourceEncoding": "latin1", "targetEncodings": ["GBK", "Latin-1"], "confirmLabel": "确认并重命名" }, "renamePrompt": "请输入正确的文件名（不含扩展名）：", "wrongText": "这个名字不对。再看看工具里的预览。", "flag": "memoRestored" }`。前端用 `name` 乱码串（`¼ÇÒä.txt`）按 Latin-1 取字节再用 `TextDecoder('gbk')` 计算 GBK 预览（不把正确中文写入内容）；重命名输入走后端 `validate`；成功写 `flags.memoRestored=true`，文件回到桌面（`parentId=null`）、名字更新为通过校验时输入+原扩展名。注：`restore` 不提供“正确答案”字段，内容中不得出现“记忆”。
- 拖拽合并（8.3.8）：两个 handover 文件均可在桌面显示（`handover.part1` 由网站下载后 `showIf flag:downloaded:handover.part1`；`handover.part2` 由压缩包 `showIf flag:zipOpened`）；把其中一个拖到另一个图标上触发合并。

#### 8.3.2 白猫 `whiteCat`

```jsonc
"whiteCat": { "fileId": "cat-exe", "name": "小猫.exe",
  "openingLines": ["……我不认识你。", "……", "……"],
  "twistLines": ["（猫站起来，屏幕轻微的电流声）", "你走到这里了。", "……", "——周"],
  "twistTriggerFlag": "handoverMerged", "twistSeenFlag": "twistSeen" }
```
- 双击 `小猫.exe`：打开窗口，显示白猫（`client/src/agent/WhiteCat.tsx` 由 agent 工程师提供，前端在 `apps/` 中套窗口）与 `openingLines`（逐句/打字效果由前端定）。
- 当 `handoverMerged` 变 true 且 `twistSeen` 未 true：**在合并动画结束后自动弹出白猫窗口**逐句播放 `twistLines`，播放完写 `flags.twistSeen=true`（立即保存）。刷新后不重复自动播放；可在白猫窗口「重看」。
- 白猫不提及 Claude。

#### 8.3.3 `glitch`（故障转场）

```jsonc
"glitch": { "triggerPuzzleId": "pz2-duty-table", "delayMs": 1000, "flag": "glitchedTo2026",
  "toScene": "2026", "lines": ["CONNECTION LOST", "保护程序已中断会话", "SYSTEM ERROR 0x2003", "正在重连到宿主主机 …"],
  "durationMs": 2600 }
```
- 触发：`pz2-duty-table` 校验成功且批注已显示后延迟 `delayMs`（一次性；`flags.glitchedTo2026` 已 true 则不重复）；播放花屏/扫描线（约 1s）→ 蓝屏文字（约 `durationMs`）→ 切到 `toScene` 场景（写 `flags.glitchedTo2026=true`、`flags.on2026=true`、`flags.activeScene="2026"`，立即保存）。
- 刷新恢复：按 `flags.activeScene` 恢复 2026 场景；若 `glitchedTo2026=true && on2026` 也在 2026；**若异常（如在 2026 场景但 on2026 不一致）以 activeScene 为准并修正 on2026**。
- 无需真实全屏/锁定；不阻塞操作、不报错；可在任意时刻回看第一章。

#### 8.3.4 第二章邮件 `mail`

```jsonc
"mail": { "mode": "open", "title": "内网邮箱", "accountLabel": "周工 <zhouyi@mail.hongyuan.internal>" }
```
- `mode: "open"`：邮件客户端无需登录/密码，直接展示本章 `emails[]`（按 `folder` 分收件箱/已发送，`readEmails` 沿用）；第一章无 `mail` 字段，行为不变。
- 第二章 `emails[]` 仅 2 封氛围邮件（见文案草案 §8），不放关键凭证。

#### 8.3.5 `websites`（内嵌 CodeHub）扩展

- 网站 `accounts[]`：`{ "username": "wk01", "role": "wk", "puzzleId": "pz2-shadow-account", "displayName": "wk01" }`。
- 项目 `visibility`：`"public" | "private"`；`owner`：所属用户名（如 `"wk01"`）。前端：登录后显示 `visibility !== "private"` 或 `owner === 当前登录用户名` 的项目；未登录只显示 public。
- `wk-01` 项目文件：`{ "path": "handover.part1", "language": "Markdown", "content": "……", "downloadable": true, "fileId": "handover.part1", "downloadLabel": "下载" }`；点击下载写 `flags["downloaded:handover.part1"]=true`（立即保存）→ 周工场景桌面出现 `handover.part1` 文件（其 `showIf: {"flag":"downloaded:handover.part1"}`）。
- 章末动态（仅 `flags[chapterEnd.flag]` 为 true 后显示于 `wk-01` 仓库页/CodeHub 顶部）：
  ```jsonc
  "chapterEnd": { "flag": "handoverMerged", "repoId": "wk-01", "branch": "for-chen",
    "commit": { "author": "zhouyi", "message": "still here", "timeLabel": "今天 03:12" } }
  ```
  `timeLabel` 固定“今天 03:12”（按文案/大纲；可含当前日期由前端可选显示，不硬编码年份）。同时章末桌面的时钟若 `clock.mode === "real"` 则已是现实时间（白猫台词要求“时钟从 2003 跳到当前时间”：合并后周工场景时钟切换为现实时间，直到重置）。
- 后端脱敏保持仅移除 `puzzles[].answer`；上述字段原样下发（不含答案）。

#### 8.3.6 `webSearch`（2026 旧闻检索）

```jsonc
"webSearch": {
  "engineName": "旧闻检索", "placeholder": "搜索 2003 年的旧闻…", "searchLabel": "搜索",
  "hotKeywords": ["宏远科技", "咨询费", "机房", "审计"],
  "noResultText": "没有找到相关内容。换个关键词试试。",
  "gate": { "requiresCollected": ["news-1", "news-2", "news-3", "news-4"],
            "lockedKeywords": ["周工", "周某", "周工 宏远", "周某 宏远", "周工 周某"],
            "lockMessage": "相关资料不足：先去收集当年的相关报道（{n}/4）。",
            "unlockPageId": "zhouyi-log" },
  "pages": [
    { "id": "news-1", "url": "http://newsarchive.example/...", "title": "…", "source": "滨海晚报", "date": "2003-11-05",
      "snippet": "…", "keywords": ["宏远", "宏远科技", "林工", "林向东", "失联", "失踪", "怪事", "前员工", "程序员"],
      "collectible": true, "html": "<article>…</article>" },
    { "id": "zhouyi-log", "url": "http://oldweb.example/~zhouyi/2003/", "title": "《周工的工作记录（2003 归档）》",
      "source": "旧网页存档", "date": "2003", "snippet": "…", "keywords": ["周工", "周某", "周工 宏远", "周某 宏远", "周工 周某"],
      "collectible": false, "html": "<h1>…</h1>…", "sourceHtml": "<!DOCTYPE html>…<!-- 日记/口令 -->…",
      "viewSourceLabel": "查看源代码", "sourceHint": "查看源代码" }
  ],
  "clipping": { "title": "剪报夹", "countLabel": "剪报夹 ({n}/4)", "completeText": "事件脉络已拼合完整", "incompleteText": "还差 {n} 篇报道", "emptyText": "还没有收藏任何线索。" }
}
```
- 搜索规则（纯前端、离线、无真实网络请求）：忽略大小写与首尾空白；查询按空白拆词，每个词都需在 `keywords`/`title`/`snippet`/`source` 中命中（子串匹配）；结果列出标题、来源/日期、摘要、URL。
- 门控：若查询命中 `gate.lockedKeywords`（规范化后包含/等于）且已收藏数 < `requiresCollected.length` → 仅显示一条不可点提示 `lockMessage`（`{n}` 替换为已收藏数）；已集齐 → 返回 `unlockPageId` 对应页面（同时其它命中页面照常可列）。未集齐时 `zhouyi-log` 不得出现在任何搜索结果中（除非在 `gate.lockedKeywords` 命中场景）。
- 页面视图：渲染 `html`（仅静态标签，链接不跳转真实网络；前端可做白名单清洗）；`collectible: true` 页面提供【收藏线索】→ 写 `flags.newsClues[pageId]=true`（立即保存；`newsClues` 为对象）并可取消收藏？“收藏线索”一次性（已收藏显示“已收藏”，不可取消）；`sourceHtml` 存在时提供【查看源代码】/【返回正文】切换（源码视图用等宽字体转义显示 `sourceHtml` 原文，注释必须可见）；打开 `zhouyi-log` 时若 `sourceHint` 存在，页面角落显示不显眼的“查看源代码”小字入口（弱引导）。
- 剪报夹：浏览器工具栏显示 `countLabel`；点开列出已收藏新闻标题/来源/摘要，可点开回看（原页面视图）；集齐显示 `completeText`，否则显示 `incompleteText`。刷新按 `flags.newsClues` 恢复。
- 2026 场景中双击 `browser-2026` 打开 Browser 窗口并直接进入搜索首页（不经过第一章的网址输入/CodeHub 页面）。

#### 8.3.7 `jumpPc`（跳转电脑 + 回程程序）

```jsonc
"jumpPc": {
  "fileId": "jump-pc", "title": "跳转电脑",
  "infoLines": ["目标：周工的笔记本（2003）", "状态：连接中断（旧系统保护程序已切断会话）", "需要：回程程序", "提示：去浏览器查查当年发生了什么，或者问问那只猫。"],
  "closeLabel": "关闭", "connectLabel": "连接",
  "returnProgram": { "fileId": "return-exe", "name": "回程.exe", "description": "回程程序（黑猫给的）",
    "flag": "returnProgramGiven", "progressLines": ["正在通过回程程序重建连接…", "正在回到周工的笔记本…"],
    "toScene": "zhou", "durationMs": 2000, "returnedFlag": "returnedToZhou" },
  "reenter": { "iconId": "jump-pc-reenter", "name": "跳转电脑", "text": "连接正常。正在前往 2026 …", "toScene": "2026", "showIfFlag": "returnedToZhou" }
}
```
- 2026 场景双击 `jump-pc`：若 `flags[returnProgramGiven] !== true` → 打开窗口显示 `infoLines` +【关闭】（不写 flag、不报错、不计错误）；若已有回程程序 → 等同双击 `回程.exe` 执行回程。
- 回程：播放进度（`progressLines`，`durationMs`，可点击加速/跳过）→ 写 `flags[returnedFlag]=true`、`flags.on2026=false`、`flags.activeScene="zhou"`（立即保存）→ 切回 zhou 场景（窗口状态尽量保持，至少已读 flags 保留；可关闭已开窗口重开）。
- 周工场景双击 `jump-pc-reenter`（`showIfFlag: returnedToZhou` 可见）→ 提示 `reenter.text` → 切到 2026 场景（写 `activeScene="2026"`、`on2026=true`，立即保存）→ 可继续看新闻/剪报（`newsClues` 保留）。

#### 8.3.8 `merge`（拖拽合并名单）

```jsonc
"merge": {
  "fileIds": ["handover.part1", "handover.part2"], "flag": "handoverMerged",
  "resultFileId": "roster.md", "missingText": "还有一半。", "mergingText": "正在合并…",
  "doneText": "合并完成。"
}
```
- 两个文件都在当前场景桌面可见时，把一个文件图标拖到另一个图标上释放：若二者 id 集合等于 `fileIds` → 播放合并动画（约 1.5~2.5s 进度/逐行）→ 写 `flags[flag]=true`（立即保存）；`resultFileId` 对应 `files[]` 条目（`showIf: {"flag":"handoverMerged"}`）出现在桌面并可打开（即 `名单.md` 文案）。
- 只拿到其中之一时拖拽无效或提示 `missingText`（不写 flag）。
- `handoverMerged` 变 true 后依次：白猫窗口自动弹出逐字播放 `twistLines`（播完 `twistSeen=true`）→ 周工场景时钟切换为现实时间（`twistSeen` 或 `handoverMerged` 后）→ CodeHub `wk-01` 出现章末提交与分支（8.3.5）→ 邮件客户端/桌面出现第三章入口邮件发送入口（复用第一章 clue-email 表单，见 8.4）。
- `for-chen` 分支与 `still here` 提交内容来自 `chapterEnd`（8.3.5），不得在前端硬编码。

#### 8.3.9 `clueEmail` 扩展

- `clueEmail` 增加可选 `requiredFlag`（字符串，如第二章 `"handoverMerged"`）：后端校验 `state.chapters[chapterId].flags[requiredFlag] === true` 才允许发送，否则 `403 KEY_INFO_NOT_FOUND`；缺省时保持旧规则（第一章 `keyInfoFound`）。
- 第二章结束后（`handoverMerged === true`）前端在邮件客户端或章末界面提供与第一章一致的“留邮箱收后续线索”表单，调用 `POST /api/players/:playerId/clue-email`，请求体 `{ "email": "...", "chapterId": "chapter-02" }`；响应/错误码/隐私规则同 3.9。第二章 `clueEmail` 主题/正文见文案草案 §9.2。

#### 8.3.10 `hints` / 黑猫配置 `passphrase`

- `hints[]` 同现有结构；第二章 hints 覆盖 回收站、压缩包、排班表、2026 搜索、源码、口令、影子账号、合并 等。
- 顶层 `passphrase`（供黑猫 agent 使用，见 8.3.11）：
  ```jsonc
  "passphrase": { "puzzleId": "pz2-passphrase", "scene": "2026",
    "successFlag": "passphraseAccepted", "programFlag": "returnProgramGiven", "programFileId": "return-exe",
    "successText": "……", "wrongText": "不对。她留给你的，不是这句话。", "notNowText": "……你在说什么？" }
  ```
- 口令校验必须走后端 `POST /api/chapters/chapter-02/validate`，前端不得硬编码口令或答案。

#### 8.3.11 黑猫 agent（第二章 + 2026 段）职责边界

- agent 工程师只改 `client/src/agent/**`（及必要时 `server/src/agent/**`），不改其他前端文件；对外保持 `BlackCatAgent` 组件零 props 挂载可用，通过现有 `useGameStore` 读取 `chapterId/content/state`、调用 `validate`/`setFlag`/`recordWrongAttempt`。
- 第二章进度识别：`chapterId === "chapter-02"` 时按 flags（`memoRestored/zipOpened/dutySolved/glitchedTo2026/on2026/newsClues/passphraseAccepted/returnProgramGiven/returnedToZhou/downloaded:handover.part1/handoverMerged/twistSeen` 等）选择提示；hints 文本来自 `content.hints`（id 对应：`hint-recycle`、`hint-zip`、`hint-duty`、`hint-2026-search`、`hint-2026-source`、`hint-passphrase`、`hint-shadow`、`hint-merge`）。
- 2026 段自由输入处理顺序：`flags.on2026 === true`（且 `content.passphrase` 存在）且未 `passphraseAccepted` 时，先调用 `validate(puzzleId, input)`：成功 → 回复 `successText` + 写 `flags[successFlag]=true`、`flags[programFlag]=true`（立即保存，桌面即出现 `回程.exe`）；失败（非空输入）→ 回复 `wrongText` 并 `recordWrongAttempt()`（不再走 LLM/普通对话）；空输入不处理不计数。非 2026 阶段输入该口令不校验、不触发，回复 `notNowText` 或普通回应。
- 2026 段提示（三级）按 8.3.10 hints 与 `newsClues` 进度：集齐 4 篇后提示搜“周工”；打开周工页后主动弹一次 `sourceHint` 类启发台词（不出现口令原文）。
- 白猫组件：`client/src/agent/WhiteCat.tsx`（+样式），props 约定 `{ lines: string[]; mode: "idle" | "twist" | "replay"; onFinished?: () => void; className?: string }`，自行管理逐句/打字显示；不引入外部素材（SVG/CSS 绘制白猫，风格与黑猫一致）；不提及 Claude。

### 8.4 API 变更（后端）

- `POST /api/players/:playerId/clue-email`：请求体扩展为 `{ "email": "...", "chapterId"?: "chapter-01" | "chapter-02" }`（`chapterId` 缺省 `"chapter-01"`，保持兼容；未知章节 `404 CHAPTER_NOT_FOUND`）。服务端读取该章 `chapter.json` 的 `clueEmail.requiredFlag`（缺省 `keyInfoFound`）校验前置条件；邮件主题/正文取该章 `clueEmail`。`clue_mail_log` 迁移为 `PRIMARY KEY(player_id, chapter_id)`（旧库自动迁移：保留旧记录映射到 `chapter-01`）；每玩家每章一次 → `409 CLUE_ALREADY_SENT`。
- `POST /api/chapters/:chapterId/validate`：无需改动（通用校验）。
- `GET /api/chapters`：加载多个章节按 `order` 升序（已支持 `content/chapters/*/chapter.json`）。
- `GET /api/chapters/:chapterId/content`：脱敏仍只移除 `puzzles[].answer`；新增字段原样下发。内容校验（contentService）需接受 8.3 新字段并对第二章做基本结构校验（`scenes/files/puzzles` 引用、`webSearch.pages` 唯一 id 等），非法章节记录错误并拒绝提供。
- `POST /api/agent/chat`：`context.chapterId` 允许 `chapter-02`（及已有值）。

### 8.5 第二章 flags 汇总（前端维护，键名固定）

`hackCompleted`（第一章）、`imageMounted`（第一章）、`wkBackupDownloaded`（第一章）、`memoRestored`、`zipOpened`、`dutySolved`、`glitchedTo2026`、`on2026`、`activeScene`、`newsClues`（对象 `{ "news-1": true, ... }`）、`passphraseAccepted`、`returnProgramGiven`、`returnedToZhou`、`downloaded:handover.part1`、`handoverMerged`、`twistSeen`、`hintLevels`（沿用）、`viewedZhouyiLog`（已在 2026 打开周工日志页，供黑猫启发台词触发）、`catExeOpened`（已打开 `小猫.exe`，供黑猫“它不认识我”台词触发）、`restoredName:<fileId>`（玩家通过校验后输入的还原文件名，用于持久化显示，不硬编码答案）。第二章 `stats` 同第一章结构。

### 8.6 验收命令

- `npm run typecheck`、`npm test`（server + client）、`npm run build` 全通过；新增测试覆盖：多章节切换/重置、黑客小游戏成功进第二章、第二章各谜题校验、2026 门控与源码线索、黑猫口令、回程、合并、每章一次线索邮件、脱敏不含答案。

---

## 9. M3 契约：注册账号、活跃计时、章节/通关结算成就与排行榜（2026-12-20，用户确认）

> 用户需求：“结束后增加结算成就，通关总用时，错误次数；在最初开始的时候注册账号，结算后排名。”
> 已确认：账号 = **用户名+密码注册/登录**；结算 = **每章结算 + 通关总结算**；排名 = **多榜（总用时 / 成就分 / 错误次数）**；用时 = **仅计页面在前台且激活的活跃游戏时长**（切后台/失焦暂停；每章单独计时，总计 = 各章之和）。

### 9.1 账号（后端）

#### 9.1.1 数据库

保留 `players(id, token, created_at)` 与 `saves`。新增：

```sql
CREATE TABLE IF NOT EXISTS accounts (
  player_id TEXT PRIMARY KEY,
  username TEXT NOT NULL,            -- 显示名（保留原始大小写/字符）
  username_lower TEXT NOT NULL UNIQUE, -- 小写规范化后唯一（登录与查重使用）
  password_hash TEXT NOT NULL,       -- scrypt(password, salt, 64) 十六进制
  password_salt TEXT NOT NULL,       -- 随机 16 字节十六进制
  created_at TEXT NOT NULL,
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);
```

- 密码只存 scrypt 派生值与盐；任何响应、日志、错误信息不得回显密码/哈希/盐。
- 旧匿名玩家（只有 `players` 行、无 `accounts` 行）保持可继续使用（本地 token 已存则直接进入）；不强制迁移。

#### 9.1.2 API

- `POST /api/accounts/register`
  - 请求：`{ "username": "...", "password": "..." }`
  - 规则：`username` 字符串，trim 后长度 2–20（允许中文、字母、数字、下划线；不含空白/控制字符；正则建议 `^[\p{L}\p{N}_]{2,20}$/u`），否则 `400 INVALID_USERNAME`；`password` 字符串长度 6–64，否则 `400 INVALID_PASSWORD`；`username_lower = username.trim().toLowerCase()` 已存在 → `409 USERNAME_TAKEN`（不区分大小写）。
  - 成功 `201`：`{ "playerId": "...", "token": "...", "username": "显示名" }`（新建 player + account；无初始存档）。
  - 其他非法 body → `400 INVALID_REQUEST`。
- `POST /api/accounts/login`
  - 请求：`{ "username": "...", "password": "..." }`
  - 成功 `200`：`{ "playerId": "...", "token": "...", "username": "显示名" }`（返回该玩家的既有 token，沿用鉴权体系）。
  - 用户不存在或密码错误统一 `401 INVALID_CREDENTIALS`（相同错误信息，不区分，避免枚举；比较使用 timingSafeEqual）。
  - 缺字段/类型错误 → `400 INVALID_REQUEST`。
- 既有 `POST /api/players`（匿名创建）保留兼容，但前端首次进入不再自动调用，改为注册/登录。

#### 9.1.3 前端流程

- 本地存储 `localStorage["puzzle-computer:player"]` 扩展为 `{ playerId, token, username? }`（向后兼容仅含 playerId/token 的旧记录；旧记录视为已登录可直接进入）。
- 新增 `phase: "auth"`：bootstrap 时若无本地玩家凭证 → 进入认证界面（不自动创建匿名玩家），提供【注册】【登录】两个页签：
  - 注册：用户名、密码、确认密码；客户端先做基本校验（两次密码一致、长度）再调 `POST /api/accounts/register`；成功后写入本地凭证并继续 bootstrap（进入章节 boot）。
  - 登录：用户名、密码；调 `POST /api/accounts/login`；成功后写本地凭证并继续 bootstrap（恢复该账号云端存档）。
  - 错误提示：`USERNAME_TAKEN`→“用户名已被使用”；`INVALID_USERNAME`/`INVALID_PASSWORD`→规则提示；`INVALID_CREDENTIALS`→“用户名或密码错误”；网络错误可重试；全程不回显密码。
- 开始菜单新增“切换账号/退出登录”：清除本地凭证 → 回到 `auth` 界面（需确认弹窗，提示进度已保存在云端，登录可恢复；不影响服务端数据）。
- 旧匿名凭证（无 username）：仍可直接进入；结算/排行榜显示用户名时显示“匿名玩家”（或通过响应返回的 username；匿名玩家不允许提交总榜 — 见 9.3.2）。

### 9.2 活跃计时（前端）

- state 扩展：`chapters[chapterId].stats` 增加可选 `activeTimeMs: number`（毫秒，整数 ≥ 0，缺省 0；`normalizeChapterState` 兼容旧存档补齐 0）。`wrongAttempts`/`hintsUsed` 语义不变。
- 计时口径：仅当已认证进入游戏且页面处于前台激活时累计（`document.visibilityState === "visible"` 且窗口聚焦；`visibilitychange` / `focus` / `blur` 事件切换计时；后台/失焦/关闭页面暂停），累计到**当前章节**的 `stats.activeTimeMs`。
- 落库：内存中按秒累计；每 ≥10 秒或 `visibilitychange→hidden` / `pagehide` / `beforeunload` / `saveNow` 时随 state 保存（immediate/flush，不绕过现有保存队列）；刷新后从 state 恢复继续累计。
- `resetCurrentChapter` 清零当前章 `activeTimeMs`；`resetAllProgress` 清零全部章节计时。
- 总用时 = 所有章节 `chapters[*].stats.activeTimeMs` 之和（仅统计 state 中存在的章节）。

### 9.3 结算与成就

#### 9.3.1 成就/评分规则（前后端一致的纯规则；以后端计算为准用于排行榜）

对任一范围（单章或全程汇总）统计 `wrong = wrongAttempts 合计`、`hints = hintsUsed 合计`、`timeMs = activeTimeMs 合计`：

- **成就值**：`score = max(0, 100 - 2 * wrong - 1 * hints)`（整数 0–100）。
- **称号 `title`**（按顺序取第一个命中）：
  1. `wrong === 0 && hints === 0` → `零失误`
  2. `wrong <= 3 && hints <= 3` → `独立思考`
  3. `score >= 70` → `福尔摩斯再世`
  4. 其他 → `真相追寻者`
- **成就徽章 `achievements[]`**（`{ id, name, description }`，按顺序）：
  1. `zero-mistake` 零失误 — `wrong === 0`：“全程没有提交过错误答案”
  2. `no-hint` 独立通关 — `hints === 0`：“没有使用任何提示”
  3. `speedrun` 速战速决 — 单章 `timeMs <= 20 * 60 * 1000`（20 分钟）/ 全程 `timeMs <= 45 * 60 * 1000`（45 分钟）：“用时不超过 {20/45} 分钟”
  4. `truth-seeker` 真相追寻者 — 恒得（通关/完成本章）：“完成了本章（全程通关）的调查”

> 规则常量集中在后端 `settlementRules` 模块与前端 `lib/settlement.ts`，两边实现一致并由测试保证。

#### 9.3.2 章节结算与通关总结算（前端）

- **章节通关判定**：该章 `flags.clueEmailSent === true`。前端在 `POST /api/players/:playerId/clue-email` 成功（`200 sent:true`）或返回 `409 CLUE_ALREADY_SENT` 时立即写入 `flags.clueEmailSent = true`（immediate 保存；第一章、第二章通用）。
- **章节结算**：某章首次 `clueEmailSent === true` 且 `flags["settlementSeen:" + chapterId] !== true` 时，显示全屏/模态结算面板：章节标题、本章活跃用时（格式化 mm:ss / hh:mm:ss）、错误次数、提示次数、成就值、称号、成就徽章列表、按钮【继续】；关闭时写 `flags["settlementSeen:" + chapterId] = true`（immediate 保存，刷新不重复自动弹出；可通过开始菜单“结算/排行榜”重看）。
- **通关总结算**：当 `/api/chapters` 中**全部章节**的 `flags.clueEmailSent === true` 时触发（顺序：先展示最后一章的章节结算，关闭后再进入总结算；若之前已全通则进入桌面后补触发）：
  - 前端调用 `POST /api/players/:playerId/settlement`（Bearer，无请求体或 `{}`）提交/刷新成绩（幂等 upsert）；成功后展示总结算面板：总用时（各章之和）、总错误次数、总提示次数、成就值、称号、成就徽章、章节明细（每章用时/错误/提示/成就值/称号）、**排行榜**（三个榜单页签：用时榜/成就榜/错误榜，Top 50，标出“我”），按钮【继续/关闭】；关闭写 `flags.finalSettlementSeen = true`；失败时显示可重试（不阻塞游戏，可稍后从开始菜单“结算/排行榜”再次提交/查看）。
  - 开始菜单新增“结算/排行榜”：查看已通关章节的结算（重算展示）与总榜（调用 `GET /api/leaderboards`）；若已全通可重新提交/刷新自己的成绩。
  - 匿名玩家（无账号）章节结算正常展示；通关总结算仍展示个人成绩，但排行榜提交返回 `403 ACCOUNT_REQUIRED`（前端提示“注册账号后才会进入排行榜”，可回顾榜单）。

### 9.4 排行榜（后端）

#### 9.4.1 数据表

```sql
CREATE TABLE IF NOT EXISTS leaderboard (
  player_id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  total_time_ms INTEGER NOT NULL,
  wrong_attempts INTEGER NOT NULL,
  hints_used INTEGER NOT NULL,
  achievement_score INTEGER NOT NULL,
  title TEXT NOT NULL,
  chapters_json TEXT NOT NULL DEFAULT '[]',
  finalized_at TEXT NOT NULL,
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);
```

#### 9.4.2 API

- `POST /api/players/:playerId/settlement`（Bearer 鉴权，错误同 state 接口 401/404）
  - 前置校验：玩家必须已有账号（`accounts` 行），否则 `403 ACCOUNT_REQUIRED`；读取该玩家存档 state，必须 `chapters` 中存在 `chapters` 清单（`GET /api/chapters` 拉取顺序）里的**每一个章节**且 `chapters[id].flags.clueEmailSent === true`，否则 `403 NOT_ALL_CLEARED`；无存档同 `403 NOT_ALL_CLEARED`。
  - 服务端从存档统计：`totalTimeMs = Σ max(0, floor(stats.activeTimeMs ?? 0))`、`wrongAttempts = Σ max(0, floor(stats.wrongAttempts ?? 0))`、`hintsUsed = Σ ...`；按 §9.3.1 计算 score/title/achievements 与各章明细（章节标题来自 content 元数据/chapters 列表）。
  - Upsert `leaderboard`（同一玩家覆盖更新，`finalized_at` 更新为当前 ISO 时间）。
  - 响应 `200`：
    ```jsonc
    {
      "settlement": {
        "username": "…", "totalTimeMs": 123000, "wrongAttempts": 1, "hintsUsed": 0,
        "achievementScore": 98, "title": "独立思考",
        "achievements": [{ "id": "speedrun", "name": "速战速决", "description": "…" }],
        "chapters": [{ "chapterId": "chapter-01", "title": "第一章：…", "chapterTitle": "第一章：…", "achievementTitle": "独立思考", "activeTimeMs": 60000, "wrongAttempts": 1, "hintsUsed": 0, "achievementScore": 98 }],  // 注：章节明细中 title/chapterTitle 为章节标题，称号在 achievementTitle（2026-12-20 裁决，避免与章节标题键名冲突）
        "finalizedAt": "ISO"
      },
      "leaderboards": { "time": [Row…], "achievement": [Row…], "mistakes": [Row…] }
    }
    ```
    其中 `Row = { rank, username, totalTimeMs, wrongAttempts, hintsUsed, achievementScore, title, isMe }`（排行榜 Top 50；`isMe` 仅在该玩家的 settlement 响应中按 playerId 标记；不返回 playerId/token/邮箱）。
- `GET /api/leaderboards`（公开，无鉴权）→ `200 { "leaderboards": { "time": [PublicRow…], "achievement": […], "mistakes": […] } }`，`PublicRow = { rank, username, totalTimeMs, wrongAttempts, hintsUsed, achievementScore, title }`，各榜 Top 50。
- 排序（并列时依次比较，均唯一化）：
  - `time`（总用时榜）：`total_time_ms ASC, wrong_attempts ASC, hints_used ASC, finalized_at ASC`
  - `achievement`（成就榜）：`achievement_score DESC, total_time_ms ASC, wrong_attempts ASC, finalized_at ASC`
  - `mistakes`（错误榜）：`wrong_attempts ASC, hints_used ASC, total_time_ms ASC, finalized_at ASC`
  - `rank` 从 1 开始连续编号。
- 隐私：排行榜只存/只返回用户名与成绩统计；不含邮箱、token、密码哈希、存档原文；日志不打印密码/哈希/存档。

### 9.5 前端 API 客户端（增量）

- `registerAccount(username, password)` → `POST /api/accounts/register`
- `loginAccount(username, password)` → `POST /api/accounts/login`
- `submitSettlement(playerId, token)` → `POST /api/players/:playerId/settlement`
- `getLeaderboards()` → `GET /api/leaderboards`

### 9.6 验收命令（M3 增量）

- `npm run typecheck`、`npm test`（server+client）、`npm run build` 全通过。
- 后端测试：注册校验/重名/大小写唯一/密码哈希不落明文/登录成败/错误码；结算规则（score/title/achievements 边界）；未全通 403、匿名 403、全通后 200 与 upsert、三榜排序与并列规则、Top 50 截断、响应不含敏感字段。
- 前端测试：auth 流程与本地凭证读写、计时累加/可见性暂停/落库/重置、章节结算与总结算触发条件/只弹一次、成就规则与后端一致、排行榜渲染数据、旧存档兼容（缺 activeTimeMs → 0）。

---

## 10. M2 v0.3 结构增强（2026-12-20 用户追加，见 `第二章周工的秘密.md` §14；已确认项）

> 用户确认：company 名统一为“宏远科技”（§14.4 的“宏业科技”为笔误）；清理倒计时超时后弹窗【再试一次】立即重开（不限次数，文件留在桌面，每次超时 wrongAttempts +1、clean.log 多一条“未完成”）；`pz2-log-gap` 输入入口 =「工作」文件夹窗口的“按日期打开”输入框；`票根.png` / `card_0203.jpg` 由程序生成像素风占位图。本节为 §8 的增量，冲突处以本节为准。

### 10.1 新增谜题

| puzzleId | 名称 | 答案 | 校验 |
|---|---|---|---|
| `pz2-log-gap` | 缺失的那一天 | `10-13`（`ci-exact`） | 服务端 validate；前端「按日期打开」直接调 `POST /validate`（不经过 store.validate），失败不写 flag、不计 `wrongAttempts` |
| `pz2-access-card` | 门禁卡归属 | `oneOf ["陈浩","小陈"]`（ignoreCase true） | `门禁记录.txt` worksheet 提交走 store.validate（错误计一次） |

### 10.2 内容增量（`chapter-02/chapter.json` + `assets/` + `chapter-01/chapter.json`）

- `clean.log`：zhou 桌面初始可见文本文件；内容三行（§14.1）：
  `[SYSTEM] 远程维护客户端 v1.2 — 操作日志`、`2003-10-22 04:10  DELETE  1204 files  (user: admin)`、`2003-10-23 03:52  DELETE   318 files  (user: admin)`、`2003-11-02 03:05  DELETE    97 files  (user: admin)  ... 中断`（注意：文档“三条记录”对应三个 DELETE 行）。
- `我的文档/工作/`：初始 23 份日志（`10-01`…`10-12`、`10-14`…`10-24`，**无 `10-13`**）；`10-13.txt` 作为隐藏文件 `showIf: { "flag": "logGapSolved" }`，内容 `10-13\n（今天不记）`（两行）。
- 工作文件夹 `work`（folder 文件）新增 `dateLookup`：
  ```jsonc
  "dateLookup": { "puzzleId": "pz2-log-gap", "label": "按日期打开", "placeholder": "如 10-01",
    "notFoundText": "没有找到这一天的日志。", "successFlag": "logGapSolved", "extension": ".txt" }
  ```
  前端：查看该文件夹时在窗口底部显示输入框；输入 trim 后若非空：若匹配现有子文件（`name` 等于 `输入 + extension` 或 `输入` 去掉扩展名后相等，大小写不敏感）→ 直接打开该文件；否则调用 `POST /api/chapters/chapter-02/validate { puzzleId: dateLookup.puzzleId, input }`（**直接用 api.validatePuzzle，不经 gameStore.validate，不计 wrongAttempts**）：成功 → `setFlag(successFlag, true, { immediate: true })` 并打开/显示 `10-13.txt`；失败或请求错误 → 显示 `notFoundText`（任何文案不得出现“缺失/少了一天”）。
- `门禁记录.txt`：`wk_private.zip` 解出（`showIf flag:zipOpened`），`type: "worksheet"`，内容按 §14.4（`01:58 卡号 0203 入 机房（刷卡成功） / 02:47 卡号 0203 出 机房 / 02:49 卡号 0203 入 机房（未成功）`，不标注归属）；`worksheet`: `{ puzzleId:"pz2-access-card", puzzleTitle:"卡号 0203 的登记人", promptLabel:"卡号 0203 的登记人是：", wrongText:"不对。再看看别处有没有提到这张卡。", solvedFlag:"cardIdentified", unlockedContent:"卡号 0203 登记人：陈浩（已离职）", glitchTrigger:false }`。
- `交接清单.txt`：`wk_private.zip` 解出（`showIf flag:zipOpened`）文本，第一行收件人为周工的地址（文案 §14.9）。
- **`A:` 软盘**：内置特殊图标 id `"floppy-a"`（显示名 `A: 软盘`，加入 zhou `scenes[].icons`）。其内文件 `parentId: "floppy-a"`：
  - `README.txt`（text）；
  - `handover.part2`：`type:"text"`、`name:"~$temp"`、`parentId:"floppy-a"`、`content` = handover.part2 正文（含新增末行“他的卡在我这儿。”），`floppyRestore: { "menuLabel": "取消删除", "resultName": "handover.part2", "flag": "floppyRecovered" }`。`wk_private.zip` 不再释放 `handover.part2`（去掉其 `showIf zipOpened`；archive 释放文件为 `logs` 已初始可见、`duty-table.xls`、`keys.txt`、`门禁记录.txt`、`交接清单.txt`）。
  - 前端：打开 `A: 软盘` 窗口列出其内文件可打开；对带 `floppyRestore` 的文件右键菜单显示 `menuLabel`（取消删除）→ `setFlag(flag, true, { immediate: true })`；之后该文件显示在 zhou 桌面根（`parentId` 视为 null、显示名 `resultName`），可拖拽合并、刷新恢复；在此之前桌面不显示它（`showIf`/可见性由恢复状态决定）。
- `票根.png`：`parentId:"recycle-bin"`（回收站初始可见，唯一未删除项），`type:"image"`、`name:"票根.png"`、`src:"/content-assets/chapter-02/ticket_stub.png"`、`meta.description:"2003-02-15 · 老特拉福德 · 东看台"`；资产 `content/chapters/chapter-02/assets/ticket_stub.png`（程序生成像素风占位：2003-02-15 球票、两个座位号、一侧未撕）。
- `card_0203.jpg`：zhou 场景桌面根，`type:"image"`、`name:"card_0203.jpg"`、`src:"/content-assets/chapter-02/card_0203.jpg"`、`showIf:{"flag":"handoverMerged"}`、`meta.description:"工牌复印件 · 卡号 0203"`；资产 `content/chapters/chapter-02/assets/card_0203.jpg`（占位图只显示卡号 0203 与人像剪影，**不得出现“陈浩/小陈”姓名**）；加入 zhou icons。
- 合并：`merge.resultFileId` 仍为 `roster.md`，`card_0203.jpg` 同步因 `showIf handoverMerged` 出现（均可拖拽）。
- 新闻 ③：正文补充“该卡登记人为已离职员工”（不出现姓名）；公司名统一“宏远科技”。
- CodeHub：第二章内嵌 `websites` 增加只读公开项目 `sys-audit`（`visibility:"public"`，无需登录可见；含最少文件 + commits，其中至少一条作者为 `chenhao (0203)`）；第一章 `sys-audit` 的 commits 同样至少一条作者显示 `chenhao (0203)`（§14.14）；第一章项目周报不加卡号。
- `chapterEnd.flag` 改为 `"filesRescued"`；`clueEmail.requiredFlag` 改为 `"filesRescued"`；`whiteCat.twistTriggerFlag` 仍 `"handoverMerged"`、`twistSeenFlag` 仍 `"twistSeen"`。
- 顶层新增 `cleanup`：
  ```jsonc
  "cleanup": {
    "triggerFlag": "twistSeen", "flag": "filesRescued",
    "requiredFileIds": ["roster.md", "card_0203.jpg"], "targetIconId": "floppy-a",
    "durationSec": 30, "wrongOnTimeout": 1,
    "title": "远程清理程序正在运行",
    "runningLines": ["正在删除：我的文档/工作/…", "正在删除：我的文档/公司资料/…"],
    "stopPercent": 87, "successText": "已复制 2 个文件", "stoppedText": "CONNECTION LOST",
    "timeoutText": "清理未完成。东西还在——再试一次。", "retryLabel": "再试一次",
    "failCleanLogLine": "[SYSTEM] 2003-11-02 03:12  RESCUE 未完成  (user: admin)"
  }
  ```

### 10.3 前端行为（周工场景 / 章末）

- **日期查找**：见 10.2 `dateLookup`。
- **A: 软盘**：内置图标 `floppy-a`（`lib/scenes.ts` 特殊图标集合新增）→ 打开文件浏览窗口（虚拟目录 `floppy-a`，类似回收站）；`floppyRestore` 右键“取消删除”恢复（见 10.2）。
- **清理倒计时**：当 `flags[cleanup.triggerFlag（twistSeen）] === true` 且 `flags[cleanup.flag（filesRescued）] !== true` 时（白猫 twist 播放结束回调后立即；刷新后若满足同样条件在桌面挂载时自动重开一次 30s 倒计时）：
  - 显示**非阻塞的系统级窗口**（如右上角浮窗，标题 `cleanup.title`）：进度条随 `durationSec`（30s）推进、显示百分比（最大到 `stopPercent` 前正常递增）、轮播 `runningLines`；窗口自身可接收指针但不得用全屏遮罩拦截桌面拖拽（玩家需要拖桌面图标）。
  - 玩家把 `requiredFileIds` 中每个桌面文件图标依次拖到桌面 `floppy-a` 图标上（拖到即可，不需打开窗口）：每个文件被“收集”（可保留桌面图标但标记已复制/置灰）；全部收集完成（时间未到）→ 成功：显示 `successText`、`stoppedText`（停在 87% 处），`setFlags({ [cleanup.flag]: true, cleanupFailed: false }, { immediate: true })`，关闭清理窗口；随后桌面时钟跳到现实时间、CodeHub `chapterEnd` 提交（`still here` + `for-chen`）出现、邮件客户端“来自老K的后续线索”表单解锁（均以 `filesRescued` 为条件）。
  - 超时：`recordWrongAttempt()` × `wrongOnTimeout`（1），`setFlag("cleanupFailed", true, { immediate: true })`（`clean.log` 打开视图在 `flags.cleanupFailed === true` 时追加显示 `failCleanLogLine` 一行），关闭清理窗口并弹出提示窗（`timeoutText` + 【`retryLabel`】按钮）；点击【再试一次】→ 重新开始 30s 倒计时（收集进度清零，文件仍在桌面；不限次数，无死局）。
  - 清理窗口 z-index 高于普通窗口/黑猫面板，低于 DDoS；不调用 requestFullscreen；计时器卸载清理。
- **时钟跳转**：zhou 场景 fixed 时钟 → 现实时间，条件从 `handoverMerged/twistSeen` 改为 `flags.filesRescued === true`。
- **线索邮件表单**：显示条件 `flags[clueEmail.requiredFlag]`（第二章为 `filesRescued`），逻辑不变。
- **章节通关/结算**：仍以 `flags.clueEmailSent === true` 为准（第三章入口邮件发送成功后）。

### 10.4 黑猫（agent）

- **沉默**：第二章中，玩家自由输入规范化后（去除空白与标点符号）等于 `周一是谁`，且本会话（`sessionStorage` key 如 `ch2:silence-asked`，`resetAgentSession` 清空）尚未问过 → **不生成任何回复**：不追加助手消息、不弹气泡、不进入“正在输入”、不调用 LLM/规则；记录已问（全章仅此一次）。之后再问按普通对话/提示处理。第一章不触发。判断必须在口令校验等逻辑之前或之后均可，但不得被当作口令校验计错。
- **白猫之后**：`chapter-02` 且 `flags.twistSeen === true` 且非 2026 时，黑猫主动一次（key 如 `ch2:understood`）：`……原来是这样。`（不重复、刷新不重复、重置后可重触发；不点破 Claude）。

### 10.5 flags 增量（§8.5 追加）

`logGapSolved`、`cardIdentified`、`floppyRecovered`、`filesRescued`、`cleanupFailed`。（`cleanupFailed` 用于 clean.log 追加与状态，不阻塞重试。）

### 10.6 验收增量（叠加 §14.13）

1. 初始 `工作/` 无 `10-13.txt`；在工作文件夹输入 `10-13` 前不出现任何“缺失/少了一天”提示文案；输入 10-13 校验通过后 `10-13.txt` 出现且内容为两行；输入不存在日期仅提示“没有找到这一天的日志。”且不计 `wrongAttempts`；输入已有日期直接打开对应日志。
2. `clean.log` 初始可见（三条 DELETE 记录）；`cleanupFailed` 后追加一行 `failCleanLogLine`。
3. `门禁记录.txt`（zip 解出）不含归属姓名；`pz2-access-card` 支持 陈浩/小陈；成功后显示 `unlockedContent`。
4. `A: 软盘` 初始含 `README.txt` 与 `~$temp`；右键取消删除后桌面出现 `handover.part2`（显示名正确、可拖拽合并），刷新保持；`wk_private.zip` 不再直接给 `handover.part2`。
5. 合并后桌面出现 `名单.md` 与 `card_0203.jpg`；卡号图不含姓名；白猫台词结束后进入清理倒计时：30s 内把两文件拖到 `A: 软盘` 成功 → `filesRescued=true`、停在 87%、显示 `CONNECTION LOST`、时钟跳现实时间、CodeHub 出现 `still here`/`for-chen`、线索邮件表单出现；超时 → wrongAttempts+1、clean.log 追加未完成、提示【再试一次】并立即重开计时，可无限重试；刷新在倒计时期间会重新开始一轮，不出死局。
6. 黑猫：第二章首次问“周一是谁”（含问号/空格）无任何回复且仅一次；白猫台词后黑猫说一次“……原来是这样。”；第一章与既有测试不回归。

---

## 11. M3 应用级限流契约与已知遗留（2026-12-20）

### 11.1 应用级限流（T-309，已实现）

- 纯内存滑动窗口（按 `IP + 路由桶`），默认开启；单进程有效（重启清零，多实例不共享）。
- 规则：
  | 路由 | 限额 |
  |---|---|
  | `POST /api/accounts/register` | 5 次 / 10 分钟 / IP（失败/重名也计数） |
  | `POST /api/accounts/login` | 10 次 / 10 分钟 / IP |
  | `POST /api/players/:playerId/clue-email` | 3 次 / 10 分钟 / IP（在鉴权前计数） |
  | `POST /api/agent/chat` | 20 次 / 分钟 / IP |
- 超限：HTTP `429`，`{ "error": { "code": "RATE_LIMITED", "message": "请求过于频繁，请稍后再试" } }`，响应头 `Retry-After`（整数秒 ≥1）、`RateLimit-Limit/Remaining/Reset`；被限流请求不进入业务（不建玩家/不占位/不发信/不打 LLM），不计入窗口。
- 环境变量：`RATE_LIMIT_DISABLED=1|true` 关闭限流（调试/测试）；`TRUST_PROXY=1|true` 启用 Express `trust proxy=1`（信任 1 跳反代 `X-Forwarded-For`；未设置时不信任该头）。Nginx 反代部署必须设 `TRUST_PROXY=1` 并让 Nginx 用 `$remote_addr` 覆盖 `X-Forwarded-For`。
- 前端：注册/登录/线索邮件收到 429 `RATE_LIMITED` 显示“请求过于频繁，请稍后再试”；黑猫对话遇 429 静默降级本地规则。

### 11.2 第二章 v0.3 hints / 阶段补充

- `chapter-02.hints` 共 11 条：原 8 条 + `hint-log-gap`、`hint-access-card`、`hint-cleanup`（见 `第二章文案草案.md` §11.9 / T-310）。
- 黑猫第二章阶段 13 个：`ch2-recycle → ch2-zip → ch2-log-gap → ch2-duty → ch2-2026-search → ch2-2026-source → ch2-2026-return → ch2-shadow → ch2-access-card → ch2-merge → ch2-cleanup → ch2-end → ch2-complete`；提示顺序 `hint-recycle → hint-zip → hint-log-gap → hint-duty → hint-2026-search → hint-2026-source → hint-passphrase → hint-shadow → hint-access-card → hint-merge → hint-cleanup`。
- 旧通关存档口径（2026-12-20 用户确认）：`chapter-02` 若已有 `flags.clueEmailSent === true` 且无 `filesRescued`（M3 期旧存档），**不再自动启动清理倒计时**（视为已完成，与黑猫完成态一致）。

### 11.3 已知遗留（不阻塞交付，2026-12-20 用户确认按现状交付，后续如需修复再派单）

1. **BUG-312-01（P1，限流双斜杠绕过）**：限流中间件按原始 `req.path` 正则匹配，`POST /api/accounts//register`、`/api/players//<id>/clue-email`、`/api/agent//chat` 等双斜杠写法会被 Express 挂载层归一进入业务路由但不计入限流桶。按 `DEPLOY.md` 的 Nginx 默认配置（`merge_slashes on`）外网请求会先被 Nginx 合并斜杠，不受影响；仅直连 Node 端口/开发代理/关闭 merge_slashes 的反代环境有风险（生产请确保 3001 不暴露公网，网关层合并斜杠）。修复方向：匹配前折叠连续斜杠并补测试。
2. **BUG-312-02（P2，文档）**：已由本节补齐限流契约、v0.3 hints/阶段与遗留；`DEPLOY.md` 启动日志示例已补 `[rate-limit]` 行。
3. **BUG-312-04（P2，`hint-cleanup` 提示时机）**：`handoverMerged=true` 但 `twistSeen` 未写（白猫反转播放中）时，“给点提示”可能提前给出 `hint-cleanup`（此时清理尚未开始、拖拽无效）；不影响通关，玩家等白猫播完后即可正常触发。修复方向：待办条件收敛为 `twisted`。
4. **待确认小项**：多个玩家在同一 NAT 出口 IP 后共享限流桶（注册 5/10min、登录 10/10min、线索邮件 3/10min、黑猫对话 20/min）；时间统计按“页面 visible + 聚焦”口径，系统休眠若保持前台会一次性计入；切章会清空 agent 会话（“……原来是这样。”/“周一是谁”沉默在切回第二章时可能再触发一次）；匿名玩家切换账号弹窗统一文案；票根“回收站唯一未删”仅文案体现。
