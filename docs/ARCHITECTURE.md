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

---

## 12. 第一章 v1.1 / 第二章 v1.2 谜题改动（2026-12-20 用户更新；已确认口径）

> 依据：`第一章解谜设计.md` v1.1 §8A.4（`pz-commit-forge`）、`第二章内容整理.md` v1.2 §5.1/§15（`pz2-ghost-entry`）、`第二章文案草案.md` v1.1 §4.3（24 页日志统一体例）。已确认：①第一章 `sys-audit` **只保留 §8A.4 三条提交**（不再有 chenhao (0203) 提交；工号线索以第二章内嵌 `sys-audit` 为准）；②`10-13.txt` 恢复后正文仅 `（今天不记）` 一行；③`pz2-ghost-entry`：打开过任意 **23** 份日志即解锁【这页不是她写的】，点选列表固定 24 个日期（10-01…10-24）；④先修第一、二章，再开发第三章。

### 12.1 第一章 `pz-commit-forge`（判断型，不阻塞主线）

- **puzzle**：`{ id: "pz-commit-forge", title: "哪一条提交不是他写的", answer: { type: "oneOf", values: ["a41f2c8"], ignoreCase: true } }`。答案仅存服务端。
- **内容**（`chapter-01.websites[0].projects` 中 `sys-audit`）：
  - `commits` 恰好 3 条（顺序按 §8A.4 表格，旧 8 条替换掉）：
    1. `{ hash:"a41f2c8", author:"林工", email:"lin@hy-local.internal", message:"fix filter rules", time:"2003-10-20 02:11", changes:[{ file:"src/filter.js", additions:12, deletions:3, diff:"<unified diff 文本，含三行被注释掉的规则，注释末尾 // TODO: remove before release；不得出现 zhaoming / 按上面的要求>" }] }`
    2. `{ hash:"7d0b3e1", author:"林工", email:"lin_gong@dev-local.internal", message:"归档目录改到 /vault/2003q4，旧的先别删", time:"2003-10-15 21:40", changes:[{ file:"config/paths.json", additions:1, deletions:1, diff:"…" }] }`
    3. `{ hash:"3e88aa0", author:"林工", email:"lin_gong@dev-local.internal", message:"加个 try/catch。别再让整批日志挂掉", time:"2003-10-09 19:02", changes:[{ file:"src/archive.js", additions:5, deletions:2, diff:"…" }] }`
  - `commits` 数据模型扩展（可选字段）：`email?: string`（提交者邮箱显示用）、`changes?: Array<{ file: string; additions?: number; deletions?: number; diff: string }>`（`diff` 为纯文本 unified diff 风格，前端逐行高亮，`+`/`-` 行）。
  - `sys-audit` 项目新增可选 `forgePuzzle`（驱动提交列表上的判断题 UI）：
    ```jsonc
    "forgePuzzle": { "puzzleId": "pz-commit-forge", "buttonLabel": "这条不是他写的",
      "confirmText": "确定？选错了可以重改。", "wrongText": "不对。再看看邮箱。",
      "solvedFlag": "commitForgedFound", "solvedTag": "不是他" }
    ```
  - `邮箱配置笔记.txt` 内容更新：保留既有密码规则线索（sys + 2003 + lin），并补充说明两个地址的区别——林工自己的账号是 `lin_gong@dev-local.internal`；`lin@hy-local.internal` 是公司统一发的别名，他自己从不用。
  - `hints` 追加 `hint-commit-forge`：`title: "哪一条提交不是他写的"`；steps：①`他好像不是这个作息。` ②`你看过邮箱那本笔记吗？` ③`三条里，只有一条的邮箱不是他自己的。`（不出现答案 hash）。
- **前端交互**（`RepoView`，仅当项目带 `forgePuzzle` 时）：
  - Commits 列表每条显示 `author <email>`、时间、提交信息；点击某条提交可展开/查看该提交的 `changes`（文件名、+N −M、diff 逐行高亮：`+` 绿、`-` 红、其余普通）。
  - 列表右上显示 [buttonLabel]（未解出时）；点击进入点选模式（三条加粗高亮）→ 选一条 → 确认弹窗（`confirmText`）→ `store.validate(forgePuzzle.puzzleId, 所选 hash)`：
    * 失败：显示 `wrongText`（不揭示答案；按既有规则计一次 wrongAttempts）。
    * 成功：`setFlag(solvedFlag, true, { immediate: true })`；该提交行变灰并带标签 `solvedTag`；按钮隐藏/禁用；刷新按 flag 恢复。
  - 未点选前**不得**对任何提交行加异常标记（无红点/高亮/排序差异）；所有提交都正常显示邮箱。
- **黑猫（agent）**：第一章 flag `commitForgedFound` 纳入进度/活动识别；`HINT_ORDER` 追加 `hint-commit-forge`（第一章提示末尾、不作为主线门控）；首次 `commitForgedFound === true` 主动说一次：`……这个人上班从来不在凌晨两点。`（一次性、刷新不重复、重置后可重触发；不点破答案）。

### 12.2 第二章 `pz2-ghost-entry`（判断型，v1.2）

- **puzzle**：`{ id: "pz2-ghost-entry", title: "这页不是她写的", answer: { type: "oneOf", values: ["10-19","1019","10月19日"], ignoreCase: false } }`（答案仅存服务端）。
- **内容**（`chapter-02`）：
  - `我的文档/工作/` 的 23 份初始日志 + 隐藏 `10-13.txt` 全部改为 `第二章文案草案.md` v1.1 §4.3 的表内文本（逐字；`10-19.txt` 为单行 `10-19  林工说他清理完了。他复制东西的时候，手很稳。`；`10-13.txt` 隐藏文件 content 仅 `（今天不记）` 一行；`10-21.txt` 为 `10-21  02:20` / `我在楼下。` / `——周`）。
  - `工作` 文件夹（`work`）新增可选 `ghostEntry` 配置：
    ```jsonc
    "ghostEntry": { "puzzleId": "pz2-ghost-entry", "buttonLabel": "这页不是她写的",
      "confirmText": "确定？可以改。", "wrongText": "再看看她平时怎么写。",
      "solvedFlag": "ghostEntryFound", "revealedText": "这一页不是她写的。", "minReadCount": 23 }
    ```
  - `hints` 追加 `hint-ghost-entry`（v1.2 要求 hints 不出现 `10-19`、“篡改”、“不是她写的”等字样）：可写为 `title: "每一页的写法"`；steps：①`每一页好像都照着一个样子写。` ②`看看每一页怎么开头、最后一句写了谁、落款是什么。` ③`对照一下，有一页完全不是这个写法。`（不得出现禁用词与答案）。
  - 答案安全：`10-19` 不因本题新增到 hints/说明/配置中（文件名 `10-19.txt` 及日志正文为既有内容；`ghostEntry` 不指明目标文件）；不出现“缺失/被篡改/证据链”等字样。
- **前端交互**（`FileExplorer` 打开 `工作` 文件夹时）：
  - **阅读记录**：玩家打开任何一份工作日志（`10-XX.txt`，含通过“按日期打开”打开、含隐藏恢复的 `10-13.txt`）时，把该日期/文件记入 `flags.workLogsRead`（对象或数组，如 `{ "10-01": true, ... }`；去重；immediate 保存）；刷新保留；重置清空。`已读份数 = workLogsRead 中属于工作文件夹的日期数`。
  - 当 `已读份数 >= ghostEntry.minReadCount（23）` 且 `flags[solvedFlag] !== true` 时，在「工作」文件夹窗口右上显示 [buttonLabel]；未满足时不显示任何提示/角标。
  - 点击进入点选模式：显示固定 **24** 个日期（`10-01` … `10-24`，来自工作文件夹全部子文件按日期排序，含隐藏的 10-13；加粗高亮可选）→ 选一天 → 确认弹窗（`confirmText`）→ `store.validate(ghostEntry.puzzleId, 所选日期字符串)`：
    * 失败：显示 `wrongText`（按既有规则计一次 wrongAttempts；不列判据）。
    * 成功：`setFlag(solvedFlag, true, { immediate: true })`；并记录玩家选中的日期（如 `flags.ghostEntryFile = "<所选日期对应的文件名>"`，玩家的输入派生，不硬编码答案）immediate；之后打开该日期的日志文件时，在正文顶部显示一行灰色 `revealedText`（在文件列表/图标上不加任何异常标记）；刷新保持；已解出后按钮隐藏或禁用。
  - `10-19` 在解出前不得有任何视觉异常标记。
- **黑猫（agent）**：`ghostEntryFound`、`workLogsRead` 纳入第二章活动/进度识别；`CH2_HINT_ORDER` 追加 `hint-ghost-entry`（建议放在 `hint-log-gap` 之后、`hint-duty` 之前；待办条件：`workLogsRead` 已读 ≥23 且 `ghostEntryFound !== true` 且未进入 2026/未合并；内容缺该 hint 时安全跳过）；不新增气泡。

### 12.3 服务端校验/测试

- `contentService` 接受并基本校验新字段：`projects[].commits[].email`（可选字符串）、`commits[].changes`（可选数组：file 非空字符串、diff 字符串、additions/deletions 可选非负数）、`projects[].forgePuzzle`（puzzleId 存在、solvedFlag/buttonLabel 非空字符串等）、`folders[].ghostEntry`（puzzleId 存在、solvedFlag/minReadCount 等）。
- `validate` 复用 `oneOf`，无需新增校验类型。
- 更新受影响测试：第一章 sys-audit commits 恰好 3 条（旧“至少 5 条”断言与新设计对齐，其他仓库仍 ≥5）；第二章 10-13 内容、10-19 单行、24 页体例、`pz2-ghost-entry` 答案容错；答案安全扫描（前排前端代码与脱敏内容中 `a41f2c8` 只在原始 puzzles 答案；hints 不含 hash/10-19；`ghostEntry` 不含 10-19）。

---

## 13. 第三章《上面的人》+ 结局层契约（2026-12-20，依据 `第三章大结局.md` v1.7 与 `第三章文案草案.md` v0.1）

> 文案以 `第三章文案草案.md` 为准；答案只存服务端 `chapter-03/puzzles[].answer`。已确认口径：档案屏“送交人”只允许 `周工` 或留空；2026 搜索按 v1.6（无品牌极简搜索框、12 词、搜“周工”0 条后 Claude 补第四句“她把自己删掉了。”、搜齐 4 主词解锁 `wk-01` 每年 commit）；公开渠道只给发帖回执不建静态页；保留陈浩 2019 彩蛋；`pz3-bridge` 用大纲措辞；新闻正文纯文字不配图；`wk-01` 每年 commit 不在第二章提前露；`pz3-forgery` 不加二次确认；数据类文件用代表性数据集（数百行）+统计信息；结局三档阈值 `score>=96` 洞察 / `>=75` 还原 / 其他代价（score = max(0,100−2×wrong−1×hints)，跨章合计）。

### 13.1 第二章 → 第三章入口（chapter-02 增量）

- `clueEmail` 正文更新（保留主题“名单上第二个人”，追加链接行 `http://codehub.internal/for-chen`）。
- `websites[]`（CodeHub）`projects[]` 支持可选 `branches: Array<{ name, showIfFlag?, commits: Array<{ hash, author, email?, message, time, attachment?: { name, sizeLabel, statusText, grantsFile, flag } }> }>`；`wk-01` 增加分支 `for-chen`（`showIfFlag: "filesRescued"`，一条 commit：author `zhouyi`、message `still here`、time `今天 03:12`，附件 `chen_ws.img`（`1.4 GB`，`上传中断，已校验`，`grantsFile:"chen_ws.img"`，`flag:"chenImgDownloaded"`））。
- 前端 RepoView：有 `branches` 时提供分支切换/展示（默认分支 master；点 for-chen 显示该分支 commits 与附件【下载】；下载写 flag（immediate），提示已下载）。
- `files[]` 新增 `chen_ws.img`（scene zhou、根、type `program`、programId `mount-image`、`showIf: {"flag":"chenImgDownloaded"}`、`mountImage: { enterChapterId:"chapter-03", flag:"imageMounted", durationMs:2000, lines:["正在挂载 chen_ws.img …","1.4 GB · 校验通过 · 只读快照"] }`）；双击播放挂载进度 → 写 flag → `ensureChapterState` + `switchChapter("chapter-03")`；已挂载后再双击仍可进入。

### 13.2 chapter-03 内容 schema

- 顶层：`schemaVersion:1`、`id:"chapter-03"`、`title:"第三章：上面的人"`、`order:3`、`boot.lines`（草案 §2.1）、`accounts:[{ id:"chenhao", displayName:"陈浩", avatar:"owner", isGuest:false, loginPuzzleId:"pz3-boot" }]`；新增 `login`: `{ fixedUsername:"chenhao", hintText:"密码提示：她的生日。", flag:"chenLoggedIn", maxFailuresHint:5, failHintText:"她不是他女儿。你想想为什么照片上有三个小孩。" }`（失败提示 = hintText；失败计数正常 `wrongAttempts+1`；成功后写 flag 进桌面）。
- `scenes`: 单场景 `id:"chen"`、`taskbarLabel:"2003-11-14 · 陈浩的工位机"`、`wallpaper:"desk-frozen"`（新增内置壁纸 key，冻结桌面质感）、`clock:{ mode:"fixed", text:"2003-11-14 16:40" }`、`icons`。
- `files[]`：沿用既有类型；程序类统一 `type:"program"` + `programId`：
  `iomega`（Iomega 工具）、`vss`（sys-audit_ws）、`diff-view`（源码对比）、`csv-table`（导出记录.csv）、`audit-log`（audit_2003.log）、`pdf-scan`（审批单_扫描.pdf）、`outlook`（Outlook Express）、`scanpst`（scanpst）、`image-compare`（部门合影.bmp）、`audit-exe`（audit.exe）、`drawer`（上锁抽屉）、`cat-exe`（猫.exe，结局附件）。新增可选 `files[].onOpenFlag?: string`（打开该文件时写 flag=true immediate，如林工字条 `linNoteFound`）。
- 新谜题：`pz3-boot`(ci-exact `980604`)、`pz3-zip-session`(oneOf `filter_v09.cpp`,`filter.cpp`,`filter_v09`, ignoreCase true)、`pz3-vss`(oneOf `20020902`,`2002-09-02`)、`pz3-diff`(oneOf `northbridge`,`NORTHBRIDGE CONSULTING LTD.`, ignoreCase true)、`pz3-pivot`(oneOf `20031017`,`2003-10-17`,`1017`)、`pz3-forgery`(oneOf `20031114`,`2003-11-14`,`1114`)、`pz3-receipt`(oneOf `20031022`,`2003-10-22`,`1022`)、`pz3-signature`(oneOf `20031018`,`2003-10-18`)、`pz3-audit`(`{ type:"cardSet", required:[2,3,5], forbidden:[4] }`；input = 逗号分隔卡号如 `"2,3,5"`，服务端解析集合判断：包含全部 required 且不含任何 forbidden；多余卡号允许)、`pz3-bridge`(`{ type:"choiceSet", values:["A+B","B+A","A+C","C+A","A+D","D+A","B+C","C+B","B+D","D+B","C+D","D+C"], canonical:"A+B" }`；input 为两个字母组合（忽略大小写/空格，规范化为 `A+B` 形式），命中任一为 success)。
- 顶层功能配置（供前端各 app 与结局层读取；字段可按实现微调但需文档化）：
  - `iomega`: `{ fileId, windowTitle, progressPercent:97, remainingLabel:"3 MB", writtenFiles:[{name,size,status}], puzzleId:"pz3-zip-session", prompt:"写不进去的那个文件是：", wrongText, flag:"sessionOpened", trayText:"Iomega — 已暂停", trayTooltip:"有 1 个写入会话未完成" }`
  - `vss`: `{ fileId, windowTitle, fileName:"filter.cpp", checkedOutBy:"chenhao", checkedOutAt:"2003-10-15", prompt:"VSS 密码：", puzzleId:"pz3-vss", wrongText, failHintThreshold:3, failHintText:"他所有密码都跟“第一次”有关。", flag:"vssRestored", failCountFlag:"vssFailCount" }`
  - `diff`: `{ fileId, leftLabel, rightLabel, left, right, prompt:"这条通道通向谁？", puzzleId:"pz3-diff", wrongText, flag:"filterDiffed" }`
  - `csvTable`: `{ fileId:"export.csv", columns, rows (代表性数百行，CSV 或数组), pivot:{ hotDate:"2003-10-17", operator:"chenhao", destination:"NORTHBRIDGE-CONSULTING", prompt:"异常的那一天：", puzzleId:"pz3-pivot", wrongText, flag:"pivotFound", successText:"已标记", forgedRowMarker:"[已标记为不可信]" }, forgery:{ prompt:"这张表最后一次被动过的日期：", puzzleId:"pz3-forgery", wrongText, flag:"forgeryFound", unlockAuditLog:true } }`；文件属性按 `meta.createdAt:"2003-09-01 09:12"`、`meta.modifiedAt:"2003-11-14 09:12"`、`meta.sizeLabel:"1,284 KB"` 展示；`sys_events.log` 文本含 `2003-10-17 18:03  导出记录.csv  写入完成`（不高亮）。
  - `auditLog`: `{ fileId, columns:["时间","账号","动作","字节数"], rows (代表性数百行，含 `2003-10-22 04:07  chenhao  EXPORT  412MB`), defaultSort:"时间", sortable:["字节数"], puzzleId:"pz3-receipt", flag:"realExportFound", wrongText:"不是这一条。", headerFlashAfterMs:180000 }`；默认时间升序；点表头字节数切换升降序；点某行 → 将其日期压缩为 YYYYMMDD 调 validate（成功写 flag；失败 `wrongText` 计一次）。
  - `signature`: `{ fileId, title, printedDate:"2003-10-18", pencilDate:"10.20", handwritingDate:"10-18", hotspot:{ x:0.74, y:0.80, radius:0.09 }, holdMs:1500, puzzleId:"pz3-signature", flag:"signatureFound", noteLine:"他们连签字都是打印的。" }`（放大镜可拖动/滚轮缩放；命中热点持续 holdMs 后把 handwritingDate 去非数字作为 input 调 validate；页眉打印体最“正式”、页边铅笔字、右下角手写被红章压住）。
  - `outlook`: `{ fileId, inbox:[{from,to?,subject,time,body,unread}], deletedMail:{ from, time, subject, body, flag? }, repair:{ toolFileId:"scanpst.exe", label:"修复 outlook.pst", durationMs:1500, flag:"outlookRepaired" }, callLog:{ time:"2003-10-22 03:12", type:"呼出", duration:"4分12秒", number:"021-****-***" } }`
  - `drawer`: `{ fileId, prompt:"抽屉挂了锁。密码：", code:"0203", wrongText:"锁没开。", flag:"drawerOpened" }`（解锁后显示 `showIf drawerOpened` 的 `林工的字条.txt`，其 `onOpenFlag:"linNoteFound"`）。
  - `photoCompare`: `{ fileId, otherChapterId:"chapter-01", otherFileId:"group_photo.png", label:"与第一章对照", line:"两张照片，同一天。", flag:"photoCompared", requireChapterFlag:{ chapterId:"chapter-01", flag:"clueEmailSent" } }`
  - `auditExe`: `{ fileId, title:"audit.exe"（文件 showIf forgeryFound；check/commit 仅允许证据文件夹中当前可见的卡）, prompt:"audit>", cards:[{ id:1..7, title, content, checkLine, forgedFlag?:"forgeryFound" }], required:[2,3,5], forbidden:[4], redundant:[1,6,7], rejections:{ missing2:"…", missing3:"…", missing5:"…", has4:"…" }, successText:"证据链成立。", redundantText:"冗余项 {n} 个", puzzleId:"pz3-audit", flag:"chainBuilt", debug:{ trigger:"debug", lines:[…], flag:"debugSeen" } }`；命令：help / load evidence / check <n> / commit / debug / exit；commit 时把当前载入卡号排序 join(",") 作为 input 调 validate（服务端按 cardSet 判定；但需前端本地先判断驳回理由优先顺序：含4→缺2→缺3→缺5，命中则显示对应 rejection 不调用/或调用；建议：先走本地驳回理由展示，只有当集合满足 required 且不含 forbidden 时调 validate 确认成功后写 flag；冗余卡允许并显示 redundantText）。注意 pz3-audit 的 answer 仍只在服务端。
  - `bridge`: `{ title:"外发通道", headerLines:[…], question:"通道只够送两句话。你想让他们先看见什么？", options:[{id:"A",text},…D], maxSelect:2, terminal:{ title:"2026 · 远程终端", notice:"此处不支持粘贴", prompt:"输入：", formatErrorText:"格式：A+B" }, puzzleId:"pz3-bridge", flag:"submitted", choiceFlag:"bridgeChoice", receiptLines:[…], zhaomingMail:{ from,to,cc,subject,body }, channels:[{ id:"laok", label:"交给老K", text/receiptLines[] },{ id:"public", label:"公开", … },{ id:"keep", label:"留着", … }], choiceFlagName:"endingChosen", logout:{ line:"她说她该走了。" } }`；提交：选择 2 项 → 终端手抄输入规范化（如 `A+B` 或 `B+A`）→ validate(pz3-bridge, "A+B"/所选规范串) → 成功写 `submitted=true`、`bridgeChoice` 规范化（字母升序如 "A+B"）→ 显示回执、赵明邮件、渠道三选（写 endingChosen = laok|public|keep）。
  - `ending`: `{ archive:{ caseNo:"WK-01-C", lines:[…], nameHover:"不用记我。交给下一个。", remarkHover:"本人要求不记名。", placeholder:"（空）", options:[{ id:"zhougong", label:"周工" },{ id:"anonymous", label:"" }], invalidText:"这一栏只写一个称呼。", flag:"archiveNamed" }, claudeLines:[4 句], search:{ placeholder:"搜索…", noResultText:"没有找到相关结果", mainKeywords:[4 个], bonusKeywords:[8 个], results:[{ keyword, items:[{ id,title,snippet,body }] }…], news:{ titles:{ AB, AC, AD, default }, bodies:{ insight:{ AB, AC, AD, default }, restore:{…}, price:{…} }, sourcePrefix:{ laok:"一份匿名材料", public:"网络帖所述", keep:"未见来源的材料" }  // 正文模板为“据{来源}”，来源措辞不带“据”, nameText:{ zhougong:"一名化名周工的工作人员", anonymous:"一名不愿具名的工作人员" } } }, commits:{ repoId:"wk-01", startYear:2004, endYear:2026, date:"02-15", time:"03:12", message:"still here", author:"zhouyi", currentAuthor:"（自动化任务）" }, closingLines:[3], endings:{ insight:{ catLine:"她让我告诉你，别找她。" }, restore:{ catLine:"她说猫认人。" }, price:{ catLine:"" } }, scoreThresholds:{ insight:96, restore:75 } }`；章节 `clueEmail`: `{ subject, text(三行信), requiredFlag:"submitted", headerText:"这封信写于 2003 年。投递到 2026 年。收件人是此刻在看的你。" }`（`clueEmail.headerText` 为可选新字段，前端邮件页顶部显示）。
- `flags`：`chenLoggedIn`、`loginFailCount`（第三章登录失败累计次数，供黑猫第 5 次失败提示；登录成功后不要清零）、`sessionOpened`、`vssRestored`、`vssFailCount`、`filterDiffed`、`pivotFound`、`forgeryFound`、`realExportFound`、`signatureFound`、`outlookRepaired`、`drawerOpened`、`linNoteFound`、`photoCompared`、`chainBuilt`、`bridgeChoice`、`submitted`、`endingChosen`、`archiveNamed`、`claudeSeen`、`newsSearched`（数组：`hongyuan`,`wk01`,`zhougong`,`chenhao`）、`commitSeen`、`debugSeen`、`catCarried`、`endingSeen`（本地存储跨周目三档记录亦可）、`bridgeRevised`（改选一次后为 true）、`auditRedundantCount`（ audits 通过时冗余卡数量）、`bootFirstTry`（首次登录一次答对快照，成就“不是意外”用）、`closingSeen`（收束黑屏播完）、`seasonTwoHookSeen`（§19 黑猫第二季引子已播放/已关闭）。跨章只读 `chapter-01.flags.commitForgedFound`、`chapter-02.flags.ghostEntryFound`（不写回）。
- `hints`：第三章不配黑猫提示（可空）；黑猫台词由 agent 按 flags 触发（7 句 + 附加 2 句 + 跨章 1 句）。

### 13.3 服务端（后端）

- `validateService` 支持新答案类型：
  - `cardSet`：`{ type:"cardSet", required:number[], forbidden:number[] }`；input 解析为卡号集合（接受 `2,3,5` / `2 3 5` / `[2,3,5]` 类似格式；非法/空 → false）：必须包含全部 required 且不包含任何 forbidden（多余卡号允许）。
  - `choiceSet`：`{ type:"choiceSet", values:string[], canonical?:string }`；input trim + 转大写 + 去空白，两个字母用 `+` 连接；命中 values 任一 → true（前端据此写 bridgeChoice；`canonical` 供参考）。
- `contentService`：答案类型白名单加入 `cardSet`/`choiceSet` 并校验结构（required/forbidden 为数字数组；values 为非空字符串数组）；接受 `projects[].branches`（基本结构校验：name 非空、commits 数组、attachment 基本字段）、`files[].onOpenFlag`、`mountImage`、`clueEmail.headerText` 及新顶层配置（未知字段宽容；若校验引用则需可通过真实 chapter-03 内容）。
- 结算/排行榜：`GET /api/chapters` 将包含 3 章；`POST /api/players/:id/settlement` 要求全部 3 章 `clueEmailSent===true`（逻辑不变，自动生效）；章节标题来自章节列表。第三章结局三档/结局成就在前端本地计算展示（不强制纳入后端排行榜；如需可在后续扩展）。

### 13.4 前端（第三章）与结局层

- 入口：chapter-02 CodeHub `for-chen` 分支 → 下载 `chen_ws.img` → 桌面图标 → 挂载进度 → chapter-03 boot → 自定义登录（chenhao 固定 + 密码提示 + pz3-boot 校验 + 失败5次黑猫提示）→ 冻结桌面。
- 第三章桌面：新增内置壁纸 `desk-frozen`；任务栏标签/时钟固定 16:40；程序图标按 programId 打开对应内置窗口/应用（`Iomega`、`VSS`、`diff-view`、`csv-table`、`audit-log`、`pdf-scan`、`outlook`、`scanpst`、`image-compare`、`audit-exe`、`drawer`、`cat-exe`）；文件属性支持 `createdAt`/`modifiedAt`/`sizeLabel`；私人物件/图片按内容显示（图片占位素材由内容提供）。
- 各谜题交互与 flag 写入严格按 §13.2 配置与文案草案；`pz3-pivot` 答对只回“已标记”不得提示矛盾；`pz3-forgery` 只能由玩家主动打开属性/表格输入发现；`pz3-audit` CRT 绿字命令行；`debug` 隐藏房间；`pz3-bridge` 通道屏 32 字节 + 2026 只读终端手抄 + 回执 + 赵明邮件 + 渠道三选 + 注销序列；档案屏（周工/留空）→ 断电转场 → 2026 现代桌面（Claude 窗口三句 → 搜索 12 词/4 主词 → 0 条“周工”后第四句 → “还有一处。” → wk-01 每年 commit → 收束黑屏三行 → 结局三档末屏（黑猫台词/空椅子底稿）→ 猫.exe 跨屏 → 现实邮箱 clueEmail（顶部时间说明 + 三行信，每章一次））；结局三档按全章累计 stats 计算 score（insight>=96 / restore>=75 / price）；第三章成就（not-accident/not-fooled/own-walk/two-sentences/empty-chair）在结局/结算展示，不发“记住她”类成就；空椅子跨周目记录可用 localStorage 独立 key（重置进度不清）。
- 反说教红线（对话框/文案扫描）：不得出现“致敬/英雄/奉献/不会被忘记/国家不会忘记/旗帜/宣誓/敬礼/蜡烛/纪念碑/抓了/判了/牺牲了/记住她/不要忘记”等词。

---

## 14. 第一章黑客控制台“密钥破解”数学阶段（2026-12-20 用户追加）

- `chapter-01.hackerConsole.math`：`{ enabled: true, questionCount: 2, timeLimitSec: 45, wrongPenaltySec: 5, types: ["rsa","xor","congruence","checksum","radix"], title: "密钥破解", guideText, wrongText, timeoutText, skipLabel }`；`enabled:false` 时退回原三阶段。
- 纯前端算法生成题（答案运行时计算，内容不含答案）：RSA（p,q∈11..31 素数、φ 120~300、e∈{3,5,7,11,13,17} 互素且 d≤100，求 d）、两位数十六进制异或、一次同余方程（m∈{17,19,23,26,29}）、4 字节异或校验和、进制转换。
- 流程：注入短码正确后进入第 4 阶段；每题独立倒计时 45s；答错/换一题各扣 5s；答对进入下一题；超时或扣到 0 → 阶段失败可重试（新题/满时间，不写 flag、不计 wrongAttempts）；全部通过才写 `hackCompleted/imageMounted` 并进入第二章。

---

## 15. 内容丰富化（生活痕迹 + 剧情伏笔 + 名单碎片化，2026-12-20 用户确认）

> 用户反馈：名单与 CodeHub 内容重复、线索文字偏少/背景单薄、不像正常使用者的记录。已确认：① wk-01 仓库扩充实化 + 名单改为真正互补的两半（合并才成完整名单）；② 三章 + 跨章通用生活化内容全部加厚；③ 生活痕迹 + 剧情伏笔结合；④ 背景与线索呈现优化，**不改任何谜题答案、谜题 id、通关流程**。

### 15.1 名单碎片化（chapter-02）

- `handover.part1`（wk-01 仓库文件 + 下载到桌面的同一内容）：**“名字”半张**——
  ```
  如果我出了事，请从这几个人查起。
  —— 前半张：名字

  1. 赵明
  2. 小陈
  3. 林工
  4. 老K

  （后半张我写在别处。）
  ```
- `handover.part2`（A: 软盘 `~$temp` 取消删除后）：**“他们各自负责什么”半张**——
  ```
  —— 后半张：他们各自负责什么

  1. 清道夫项目负责人，负责“收尾”。
  2. 导出权限的经手人。他电脑里有一份原始版本。
  3. 他已经知道了，但他什么都没说。别让他卷进来。
  4. 如果以上都不在了，找他。

  密码我已经交给煤球了。它知道该带谁去。
  他的卡在我这儿。我用不上，你拿去。
  ```
- `roster.md`（合并后 `名单.md`，`showIf handoverMerged`）仍为完整名单（与旧版一致，编号+姓名+描述成行，末行“另：他的卡在我这儿。我用不上，你拿去。”可选保留原样）；合并动画/逻辑不变（前端仍展示 roster.md 静态内容）。测试不再断言 `roster === part1+"\n"+part2`，改为断言“part1 仅名字半张、part2 仅描述半张、roster 为二者合并后的完整名单（含四个姓名与四段描述及末段）”。
- `wk-01` 仓库扩充实化（仅 wk01 私有可见）：README（例如“周一自己的小工具与笔记”）、`notes/`（看球笔记、摘录、生活备忘等）、`tools/` 或 `scripts/`（无害的备份/整理小脚本）、`handover.part1`、其他历史文件；`commits` 增加若干条 2002–2003 的日常提交（保留原 1 条或调整；chapterEnd 仍动态追加 `still here`）；`issues` 1–3 条日常/交接说明；不写具体情报工作方法，不出现答案；下载文件仍为 `handover.part1`（`fileId:"handover.part1"`, `downloadable:true`）。

### 15.2 丰富化原则

- **只增不减**：不得修改/删除既有谜题答案、谜题 id、关键线索文件与关键线索文字（可润色使之更自然，但线索事实与答案不变）；不得改变 `work/` 24 份日志（数量/名称/内容体例）、第一章 `sys-audit` 恰好 3 条 commits、第三章 `evidence-1..7`/`audit_2003.log`/`导出记录.csv` 关键行/`vss.commits` 关键行/`写入清单.txt` 关键项等被测试与谜题依赖的内容（可在不破坏这些的前提下增补）。
- **不提前剧透**：新增文件/内容不得让隐藏线索提前可见（沿用/匹配现有 showIf/阶段；`cat.exe`、`audit.exe`、`handover.part2`、`evidence` 等门控不变）。
- **生活痕迹**：补充“正常人使用电脑”的记录——邮件往来（同事/行政/IT/家人/球友）、便签与待办、浏览器历史/收藏、下载记录、聊天记录（即时通讯）、购物/记账、读书笔记、看球笔记、加班/餐补、会议纪要、程序里的临时文件、回收站旧文件、CodeHub 仓库的日常 commits/issues/文档等；语言自然、有具体日期与细节，避免模板化。
- **剧情伏笔**：新增内容可呼应前两章与第三章（如 0215 看球、1902/老特拉福德、小陈的签字与薇薇、周工“规矩/上面”、赵明的“按流程”、老K 草稿、煤球），但不得新增真实机构/真实案件/真实品牌/真实链接，不写周工的具体情报工作方法，不直白描写犯罪过程。
- **红线**：第三章仍遵守反说教红线词；所有新内容不得包含任何谜题答案明文（含数字答案/口令/人名归案的“答案式”直接泄露，除既有故事文本）；脱敏与答案安全测试仍须通过。
- **测试**：各章内容任务只更新对应章节的 server 测试断言（`chapterContent.test.ts` 第一章、`chapter02V03.test.ts`/`chapter02...` 第二章、`chapter03.test.ts` 第三章）；运行 `npm run typecheck && npm test`（至少 server + 相关 client）并报告任何失败，不修改 client 源码/测试（如 client 测试因内容计数变化失败，由总工另行派前端修复）。

---

## 16. 第二章 → 第三章 黑客程序小游戏（2026-12-20 用户确认）

> 已确认：双击 `chen_ws.img` 不再直接挂载，而是打开「入侵程序」小游戏（3 关：进程点击 + 序列记忆 + 数学题）；中等难度 3 关可重试（总计约 1.5–2.5 分钟，失败/超时可无限重试，不写 flag、不计 `wrongAttempts`）；内容可配 + 算法生成（`enabled:false` 时退回原挂载进度条）。

### 16.1 内容配置（chapter-02 顶层 `hackConsole`）

```jsonc
"hackConsole": {
  "enabled": true,
  "fileId": "chen_ws.img",
  "title": "入侵程序 · CHEN-WS",
  "targetLabel": "陈浩的工位机（2003-11-14 16:40 冻结）",
  "successText": "会话已建立。正在挂载 chen_ws.img …",
  "flag": "hackCompleted",
  "stages": [
    { "id": "process", "title": "[1/3] 进程清理", "guideText": "目标机被冻结保护占用。在倒计时内点掉所有闪烁的异常进程，避开正常进程（误点扣 3 秒）。",
      "timeLimitSec": 20, "failText": "清理超时。重新试一次？", "retryLabel": "重试",
      "processCount": 9, "anomalyCount": 3, "wrongPenaltySec": 3,
      "processNames": ["kernel_tick", "iomega_svc", "outlook_agent", "audit_guard", "frozen_guard", "win_logon", "print_spooler", "disk_index", "clock_daemon", "vss_helper", "net_mount", "shell_ui"] },
    { "id": "sequence", "title": "[2/3] 恢复会话", "guideText": "按闪烁顺序依次点出十六进制信号，重建会话序列。",
      "timeLimitSec": 30, "failText": "会话序列错乱。重新来一次？", "retryLabel": "重试",
      "rounds": 3, "startLength": 4, "lengthIncrement": 1, "flashMs": 550, "gapMs": 180, "wrongPenaltySec": 3, "alphabet": "0123456789ABCDEF" },
    { "id": "math", "title": "[3/3] 密钥破解", "guideText": "通道还差最后一步：算出下面的密钥。",
      "timeLimitSec": 45, "failText": "密钥破解超时。重新来一次？", "retryLabel": "重试",
      "questionCount": 2, "wrongPenaltySec": 5, "wrongText": "密钥不对，再算一次。", "skipLabel": "换一题（-5 秒）",
      "types": ["xor", "congruence", "checksum", "radix", "modinv"] }
  ]
}
```

### 16.2 前端行为

- 入口：`chen_ws.img`（programId `mount-image`）双击时，若当前章节 `hackConsole.enabled === true` 且文件匹配 `fileId`（或 programId 匹配）且 `flags[hackConsole.flag] !== true` → 打开全屏/模态「入侵程序」覆盖层（复古黑客风，z-index 与第一章黑客控制台同层 1100，低于 DDoS；不调用 requestFullscreen、无真实网络/命令）；若 `enabled:false` 或缺少配置或已 `hackCompleted` → 直接走原 `mountImage` 挂载进度 → 进入 chapter-03。
- 三关顺序执行（标题/引导/失败/重试文案取配置）：
  1. **进程清理**：从 `processNames` 随机选 `processCount` 个进程显示为列表/网格（进程名、假 PID、状态）；其中随机 `anomalyCount` 个为“异常”（视觉闪烁/标红，需清晰可辨但无文字答案），倒计时 `timeLimitSec`；点击异常进程 → 标记已终止；点击正常进程 → 扣 `wrongPenaltySec`（不低于 0，扣到 0 即失败）；全部异常点完 → 通过；超时 → 失败界面（`failText` + `retryLabel` 重试：重新随机进程/异常、重置计时；不写 flag、不计 `wrongAttempts`）。
  2. **恢复会话**：共 `rounds` 轮，第 r 轮序列长度 `startLength + r * lengthIncrement`，字符从 `alphabet` 随机；按 `flashMs` 逐个高亮显示（间隔 `gapMs`），全部显示后玩家通过键盘输入或屏幕十六进制键盘按钮按顺序录入（显示已输入进度）；输错 → 扣 `wrongPenaltySec`（扣到 0 失败）、清空当前输入并重播本轮序列（不换题）；输对 → 进入下一轮（轮间短暂提示）；全部轮完成 → 通过；总倒计时 `timeLimitSec`；超时 → 失败界面可重试（重开第 2 关：新序列、满时间能重置）。
  3. **密钥破解**：复用第一章 `hackerMath` 生成/判定（新增题型 `modinv`：求 a 在模 m 下的乘法逆元，0<x<m；m 为小素数/26 等，a 与 m 互素），从 `types` 抽 `questionCount` 题；每题独立 `timeLimitSec`；答错/换一题扣 `wrongPenaltySec`；超时/扣到 0 失败可重试（新题、满时间）。交互/文案字段同第一章（wrongText/skipLabel）。
- 三关全部通过：显示 `successText` → 写 `flags[hackConsole.flag]`（默认 hackCompleted）immediate → 关闭覆盖层并继续原有 `mountImage` 挂载进度（写 imageMounted、切换 chapter-03）。重试不限次数，全程不写任何 flag、不计 `wrongAttempts`、不影响活跃计时以外的统计。
- 纯逻辑抽 lib（进程选择/点击判定、序列生成/回忆状态机、复用 hackerMath 含 modinv）便于测试；现有测试全部通过；不硬编码答案。

### 16.3 服务端/内容

- chapter-02 内容新增顶层 `hackConsole`（§16.1）；contentService 宽容接受未知顶层字段（如需最小校验可选）；无接口变更；`mountImage` 配置保留。

---

## 17. 第三章谜题 UX 改版（2026-12-20 用户反馈确认）

> 用户反馈：导出记录（四十倍/伪证）不知道怎么找线索；签字单放大镜字太大、停留 1.5 秒不合理。已确认：不改答案、不加第三章提示；只改界面可发现性。

### 17.1 导出记录.csv（`csvTable`）

- 窗口顶部三个明显页签：【原始数据】【按目的地汇总】【按日期汇总】；原始数据页表头“条数”可点击排序（升/降序切换，指示箭头）；汇总页显示每个目的地的总条数/记录数、每个日期的总条数/操作人（由 rows 现算，无异常高亮、无“40 倍”提示）。
- 【异常的那一天】输入框（`pivot.prompt`）固定显示在页签下方醒目位置（不再只在底部小字区）；`pz3-pivot` 成功仍只回 `pivot.successText`（“已标记”，不得提示矛盾）。
- 伪证输入（`forgery.prompt`）在 pivot 成功后显示于同区域；`pz3-forgery` 成功后 40 倍行标 `forgedRowMarker`。
- 窗口头部信息栏显示 `导出记录.csv` 的文件属性摘要（创建时间 / 修改时间 / 大小，来自文件 `meta.createdAt`/`meta.modifiedAt`/`meta.sizeLabel`）并提供【属性】按钮（复用 FilePropertiesDialog）；不做“矛盾”提示/高亮。
- 打开 `sys_events.log`（内容文件 `sys_events.log`）时，窗口顶部固定显示内容配置 `csvTable.sysEventsLastWriteLabel`（如 `最后写入：2003-10-17 18:03`），其余日志行不高亮。内容 `csvTable` 新增可选字段：`sysEventsFileId`（默认 `"sys_events.log"`）、`sysEventsLastWriteLabel`。

### 17.2 审批单_扫描.pdf（`signature`）

- 重画 `chapter-03/assets/approval_scan_p2.png`：右下角手写 `10-18` 做小、做糊、被红色公章覆盖大半（不放大/不移动放大镜看不清；放大 2x+ 可辨）；页眉打印体 `2003-10-18` 与页边铅笔 `10.20` 保持为干扰项（正常大小、较清楚）。
- 判定改为**点击确认**：`signature` 配置新增 `trigger: "click"`（默认/缺省 click）与 `confirmHint: "点击确认"`；调整 `hotspot` 使其对准新绘制的印章/手写日期位置；`holdMs` 保留字段但 click 模式下不再使用。
- 前端：放大镜/准星移入 hotspot 时显示高亮环/十字准星与 `confirmHint` 小提示；在 hotspot 内点击 → 立即以规范化手写日期（YYYYMMDD）调用 `validate(puzzleId, input)` → 成功写 `signatureFound`（immediate）并显示已确认状态；移出/换页取消高亮；刷新保持；失败静默可再点。
- 第三章继续不加提示（黑猫仍不提示）；攻略同步更新。

---

## 18. 第三章结局层 2026 搜索改版（2026-12-20 用户反馈确认）

> 用户反馈：结局层不完善、新闻少、搜索不该要求正好输入那几个词，应像浏览器搜索。已确认：真搜索（任意词按相关度检索）；新闻/网页扩到 **24–30 篇**；主线改为“发现四类内容”推进；界面加结果计数 + 关键词高亮、更像真新闻的阅读页、热搜/推荐词（不做分页）。

### 18.1 内容 schema（`chapter-03.ending.search` 重构）

```jsonc
"search": {
  "placeholder": "搜索…",
  "noResultText": "没有找到相关结果",
  "resultCountTemplate": "找到 {n} 条相关结果",
  "hotKeywords": ["宏远科技", "宏远科技 案", "WK-01", "陈浩", "清道夫", "林向东", "老特拉福德", "宏远科技 2004"],  // 热搜/推荐词（不得含“周工/周一/周某”等剧透词；可配置 6–10 个真实热词）
  "pages": [
    { "id": "hongyuan-main", "dynamic": true, "kind": "main",
      "title": "…（动态条目：展示标题/正文由 §18.2 生成，此字段可放模板标题如“宏远科技案一审开庭”）",
      "source": "滨海晚报", "date": "2004-03-16", "url": "http://newsarchive.example/2004/03/16/hongyuan-case",
      "tags": ["宏远科技", "宏远", "日志系统", "数据外送", "起诉", "一审", "开庭", "审计", "赵明", "2004"],
      "snippet": "…", "body": ["段落1", "段落2", "…"], "dynamicTitleBody": true },
    { "id": "wk01-notice", "kind": "notice", "title": "内部通报（编号 WK-01-C）", "source": "内部通报", "date": "2004", "url": "http://archive.example/notice/WK-01-C",
      "tags": ["WK-01", "WK01", "内部通报", "通报", "编号", "协助调查"],
      "snippet": "…", "body": ["内部通报", "编号：WK-01-C", "…", "经办人：（空）"] },
    { "id": "chenhao-post", "kind": "forum", "title": "有没有在宏远科技待过的？", "source": "旧论坛存档", "date": "2019-06-11", "url": "http://bbs.archive.example/thread/…", "tags": ["陈浩", "旧论坛", "宏远科技", "2019", "老陈"], "snippet": "那家公司啊，我待过。", "body": ["主题：有没有在宏远科技待过的？", "楼主：老陈", "时间：2019-06-11", "那家公司啊，我待过。"] },
    … 共 24–30 篇（含以上 3 篇 + 其余静态新闻/评论/公告/论坛帖/广告/无关噪声）…
  ],
  "news": { /* 保留：titles{AB,AC,AD,default}、bodies{insight|restore|price}、sourcePrefix、nameText（主报道动态生成用） */ },
  "milestones": { "hongyuan": "hongyuan-main", "wk01": "wk01-notice", "chenhao": "chenhao-post", "zhougong": "ZERO_RESULT" }
}
```

- 语料要求：24–30 篇，覆盖主线（主报道、WK-01 通报、陈浩旧帖、林工失联/女员工/咨询费/机房刷卡等旧闻、公司注销、后续报道、评论、行业背景）与无关噪声（球赛/旅游/猫粮/招聘/天气/二手/广告/校园等，同样可被搜到）；每篇有来源/日期/URL（虚构域名）/标签/摘要/正文（正文应有 2–6 段，可读到“为什么搜到它”）；不含真实机构/品牌/外链；红线词仍禁止。
- **“周工 / 周一” 必须 0 条**：所有页面 title/snippet/body/tags/source 不得出现子串 `周工`、`周一`（注意普通行文用“星期一/礼拜一”替代）；`still here`、`林向东` 建议也保持 0 条（可用“林某/林工/前员工”指代）；不得出现联想词/“你是不是想搜：周工”。
- 搜索匹配算法（前端纯函数）：
  - 归一化查询：trim、NFKC、转小写；按空白拆 token（中文也可直接作为子串）；空查询不搜索。
  - 匹配：对每篇 page 在 title / tags / snippet / body 拼接文本 / source 中做子串匹配；**任一 token 命中即进入结果**（多 token 时按命中权重求和排序）：权重 title+tags 3、snippet 2、body 1、source 1（同 token 多次出现按出现次数小权重累计或封顶，实现自定）；全 token 命中的排在只命中部分的前面；同分按 date 降序、再按 id。
  - 返回列表包含：title、source、date、url、snippet（把命中的 query token 用 `<mark>`/高亮片段包装，大小写不敏感；纯前端安全渲染，不 dangerouslySetInnerHTML）、score。
  - 无任何命中 → `noResultText`。
- 主线推进（“发现四类内容”）：`flags.newsSearched` 仍为数组，元素 id 为 `hongyuan`、`wk01`、`chenhao`、`zhougong`（保持与既有结算/agent/测试口径一致）：
  - `hongyuan`：玩家打开/阅读主报道（`dynamic:true` 的 page，无论通过什么查询命中）；
  - `wk01`：打开 `wk01-notice`；
  - `chenhao`：打开 `chenhao-post`；
  - `zhougong`：输入包含 `周工` 或 `周一` 的查询且结果为空（0 条）时立即记入，并触发 Claude 第四句 `她把自己删掉了。`（一次）；
  - 四个 id 齐全后 Claude 说 `还有一处。` 并出现 `wk-01` 仓库入口（既有逻辑）；不再要求输入固定四个关键词。
- 界面（`Chapter3EndingFlow`）：搜索首页显示搜索框 + 热搜/推荐词（hotKeywords 可点击直接搜）；结果页显示 `resultCountTemplate`（{n} 替换）与结果列表（关键词高亮、来源/日期/URL）；点击结果进入**新闻阅读页**（报头/来源/日期/标题/正文分段/返回结果列表/返回搜索）；主报道仍按 `bridgeChoice × tier × endingChosen × archiveNamed` 动态生成标题与正文（静态标题/正文仅作索引与回退）；`周工/周一` 查询只显示 `noResultText` 且无任何联想；Claude 小窗/“还有一处”/仓库/结局流程不变。

### 18.2 验收增量

1. 任意查询（如“宏远”“审计 宏远”“外送 数据”“WK01”“陈浩”“猫粮”“足总杯”）都能返回相关排序结果；结果数/高亮正确；无结果文案正确；不再依赖精确关键词。
2. 搜“周工”“周一”（含组合查询）恒 0 条，无联想；触发 `zhougong` 里程碑与 Claude 第四句一次；语料全文 0 次“周工/周一”。
3. 打开主报道/WK-01 通报/陈浩帖/零结果查询四种行为累计 `newsSearched` 四 id；齐全后“还有一处。”+ 每年 commit 解锁流程不变；刷新/重开持久化。
4. 24–30 篇 page 均可在搜索命中；每篇阅读页展示正常；主报道动态矩阵（12 组合×3 档×3 渠道×2 署名）仍正确、无“据据”、无未替换占位符。
5. 旧测试/前端测试同步更新并全通过；无答案/红线泄露；无真实外链请求。

---

## 19. 结局层完善：正常 2026 桌面 + 真搜索 + 年度提交改版 + 黑猫第二季引子（2026-12-20 用户反馈确认）

> 用户反馈：仓库每年提交全是 `still here`；结局的 2026 桌面不像正常桌面；黑猫最后没有实际作用，应是第二季引子。已确认：① 年度提交内容各异、仅少数年份出现 `still here`；② 2026 结局层做成正常现代电脑桌面（壁纸+图标+任务栏+窗口）；③ 黑猫作为第二季引子——收束后回到 2026 桌面，自动出现一份来自另一家虚构公司的录用/签字文件（措辞与赵明如出一辙），黑猫给出温度/传承感台词；④ 搜索按 §18 改版一并实现。

### 19.1 内容 schema（`chapter-03.ending` 增量）

- `ending.search`：按 §18.1 重构（`pages` 24–30 篇、`hotKeywords`、`resultCountTemplate`、`milestones`；不再使用 mainKeywords/bonusKeywords/results 旧结构；主报道 `dynamic:true` 仍用 `ending.search.news` 模板）。
- `ending.commits` 改版：
  ```jsonc
  "commits": {
    "repoId": "wk-01", "date": "02-15", "time": "03:12",
    "entries": [   // 2004..2026 每年一条，共 23 条，时间升序或降序由内容顺序为准（前端按 year 渲染）
      { "year": 2004, "message": "still here", "author": "zhouyi", "detail": "（可选：提交说明/改动文件）" },
      { "year": 2005, "message": "chore: rotate backup volume", "author": "zhouyi", "detail": "tools/backup_notes.sh" },
      … 中间年份各自不同（如 docs/清空剪报、script 更新、notes 维护、fix path、log check 等，真实自动化维护口吻，中文/英文混合自然），仅再出现 1–2 次 "still here"（如 2013 年），
      { "year": 2026, "message": "still here", "author": "（自动化任务）", "detail": "…" }
    ]
  }
  ```
  要求：不再每年都是 `still here`（总计出现 `still here` 3 次左右：2004 首条、中间 1 条、2026 末条，作者“（自动化任务）”）；其余年份 message 各异、像真实个人自动化维护仓库的提交；不得出现 real 品牌/外链/红线词/答案串；不出现 `周工/周一`。
- `ending.desktop`（2026 正常桌面配置，可选，缺省前端内置）：
  ```jsonc
  "desktop": { "wallpaper": "modern-2026", "taskbarLabel": "2026", "icons": ["此电脑", "浏览器", "我的文档", "回收站", "猫.exe"] }
  ```
  （前端内置现代壁纸 key `modern-2026`；图标可简化为内置现代图标集合；`猫.exe` 图标即黑猫/跨屏后的猫。）
- `ending.seasonTwoHook`（黑猫第二季引子）：
  ```jsonc
  "seasonTwoHook": {
    "triggerFlag": "closingSeen", "flag": "seasonTwoHookSeen",
    "windowTitle": "未知来源的邮件附件",
    "documentTitle": "入职确认书",
    "company": "启明信息科技有限公司",     // 虚构，非真实公司
    "documentLines": [
      "新员工：________",
      "岗位：系统运维（试用期三个月）",
      "备注：",
      "“你我都清楚，按流程来就好。”",
      "“顺便说一句，你查到的，是我们愿意让你查到的。”"
    ],
    "documentFooter": "（这封邮件没有发件人地址。）",
    "stampText": "已阅",
    "catLines": ["她把这双眼睛留给你了。", "下一个，换我陪你走。"],
    "replayHint": "点击黑猫再听一次"
  }
  ```
  - 内容文案语义：另一家虚构公司的录用/签字文件，措辞与赵明邮件如出一辙（“按流程”“你我都清楚”）；无发件人；黑猫两句台词（温度/传承感，不点破第二季具体内容，不出现“记住她”等红线词）。可微调文案，但保持克制、不出现真实机构/品牌。

### 19.2 前端（`Chapter3EndingFlow` 等改版）

1. **正常现代桌面**：2026 场景改为现代电脑桌面外观——内置新壁纸 `modern-2026`（CSS/SVG 绘制干净壁纸）、桌面图标（此电脑/浏览器/我的文档/回收站/猫.exe；图标能用内置现代像素/形状图标，风格区别于 2003 复古）、底部任务栏（开始按钮、任务栏项、时钟显示现实时间/2026）、可双击打开窗口（窗口风格现代：圆角/浅色/阴影，与 2003 复古窗口区分）。
   - **浏览器窗口**：搜索首页→结果→文章阅读页（§18），像普通浏览器（地址栏显示 `search://…` 或虚构网址、前进/返回/刷新可简化）；主报道仍动态矩阵；搜“周工/周一”0 条无联想。
   - **Claude 小窗**：右下角现代助手窗口（白底，标题 Claude），逐句显示 claudeLines 前 3 句，第四句在零结果后补；三句后缩成小光标/悬浮按钮，可重新点开对话（保留已说过内容）；不解释自身身份。
   - **邮件/现实邮箱**：收束黑屏三行后回到桌面，邮件窗口自动弹出（顶部 clueEmail.headerText、主题、三行信、留邮箱表单与既有 chapterId "chapter-03" 流程）；发送成功后回桌面；提醒已寄出。
   - 桌面“我的文档/回收站/此电脑”可打开简单占位窗口（展示少量氛围内容或“此电脑”信息）或提示，不报错；不干扰主线。
   - 保留“回到 2003 桌面”（临时隐藏结局层，桌面右下“回到 2026”重开）与【再看一次通道】改选（改选后刷新新闻按新选择）能力，入口放到现代桌面/顶栏合适位置。
2. **搜索**（按 §18）：结果页“找到 N 条相关结果”+命中高亮（<mark> 安全渲染）+来源/日期/URL；阅读页报头/来源/日期/标题/正文段落/返回结果/返回搜索；热搜词可点击；`newsSearched` 按发现四类内容累计（hongyuan=打开主报道；wk01=打开通报；chenhao=打开陈浩帖；zhougong=查询含“周工/周一”且 0 条）→ 四类齐 Claude“还有一处。”+ 仓库入口。
3. **年度提交列表**：从 `ending.commits.entries` 渲染（各年不同 message/author/detail；仅少数 still here；2026 作者“（自动化任务）”）；滚到底/点击“到底了”写 commitSeen；不再前端自行用固定 message 生成 23 条。
4. **黑猫第二季引子**：
   - 结局流程完成（`closingSeen` 写入并回到 2026 桌面）后，桌面右下/任务栏有黑猫（猫.exe 图标已是黑猫）；首次回到桌面时自动弹出 `seasonTwoHook.windowTitle` 窗口/通知（或桌面出现一个新文件图标并可双击；优先自动弹出一次 + 之后可从桌面的“未知邮件”/猫.exe 重看）：
     * 窗口展示 `documentTitle`、`company`、`documentLines`（像一份入职/确认文件，可带 `stampText` 印章）、`documentFooter`；
     * 同时黑猫出现（复用 SVG 猫或现代小猫图形）并逐句/逐条显示 `catLines`（两句：温度/传承感）；点击可继续/关闭；关闭写 `flags[seasonTwoHook.flag]=true`（immediate）；之后点击桌面猫.exe（或重看入口）可再次看到猫的两句台词（`replayHint` 提示），窗口内容可再次查看；
     * 不改变结局三档判定/新闻/邮件/结算；不新增成就、不影响排行榜；可在重置当前章后随 flags 清空重来（localStorage endings 保留）。
   - 黑猫引子气氛克制：不出现“第二季”字样/付费提示；不回退、不破坏“资料里没有她的名字”收束与三行结尾顺序（收束黑屏在前，引子在其后回到桌面时出现）。
5. 测试更新：更新/新增 chapter3Ending/Chapter3EndingFlow/Chapter3Finale SSR 与纯逻辑测试（搜索排序/高亮/零结果/四类里程碑、年度列表、黑猫引子 flag/自动弹出一次/重放、现代桌面渲染等）；现有测试同步调整；不硬编码答案/文案。

### 19.3 验收增量

1. 结局 2026 层呈现为正常现代桌面（壁纸/图标/任务栏/窗口）；浏览器搜索与 Claude 小窗、邮件窗口正常工作；不再像“极简搜索页”。
2. 任意搜索词有合理结果/排序/计数/高亮；阅读页正常；搜“周工/周一”0 条且触发第四句。
3. 仓库提交 2004–2026 每年内容不同，`still here` 仅约 3 条（2004/中间某年/2026 自动化），不再满屏重复。
4. 收束三行之后回桌面出现黑猫引子：未知来源文件（虚构公司、措辞呼应赵明）+ 黑猫两句台词（温度/传承）；`seasonTwoHookSeen` 落库、可重看；三档结局与线索邮件流程不变。

### 19.4 已知遗留（用户已接受，2026-12-20）

- **BUG-443-01（P2，接受不改）**：结局搜索中带空格的“周 工/周 一”仅在词边界成立时强制 0 条；若其后紧跟非空白标点/后缀（如“周 工？”“周 工吗”“陈浩，周 一”）则按普通查询处理，不强制 0 条、不触发 zhougong 里程碑。连续形式“周工/周一/周工？/周一是谁”与带空格独立词“周 工/周 一/宏远 周 一”均按设计 0 条；“每周 一次”等不误伤。
- **INFO 已确认设计**：入侵小游戏第 2 关保留“重播本轮”按钮（消耗总倒计时，无额外惩罚）；签字单在放大镜已位于热点内时点击页面任意位置即确认（需先出现“点击确认”提示）。
- T-439/T-441/T-443 两轮 bug 循环均通过；BUG-439-01（倒计时切后台少扣）已在 T-440 修复（绝对 deadline），T-440 引入的“每周 一次”误伤已在 T-442 修复。

---

## 20. 启动首屏注册提醒（2026-12-20 用户需求）

> 用户需求：“最开始的时候第一件事，提醒用户注册”。已确认方案：**启动首屏弹窗提醒**——首次打开游戏、Loading 之后先弹一个醒目提示，点【去注册】再进入现有注册页；已登录/登录用户不弹。

### 20.1 行为契约

- **触发条件**：`phase === "auth"`（无本地账号凭证、即将看到注册/登录页）且本机未记录过“注册提醒已看过”（localStorage 标记，如 `xp-auth-reminder-seen`）时，在注册/登录页之上先显示一个首屏提醒弹窗/遮罩；`loading`/`error`/`boot`/`login`/`desktop` 阶段不显示；已有本地凭证自动登录/恢复流程不显示。
- **弹窗内容**（复古系统提示风格，复用现有 Modal/弹窗样式，`role="alertdialog"`/`dialog`，可键盘操作、自动聚焦主按钮）：
  - 标题：如“温馨提示”或“首次游玩提醒”；
  - 正文：明确提醒“首次游玩请先注册账号”，并说明账号用于**保存云端进度、章节结算与排行榜**；已有账号可直接登录；
  - 主按钮【去注册】：关闭提醒、确保处于“注册”页签并聚焦用户名输入框；
  - 次按钮【已有账号，去登录】：关闭提醒并切到“登录”页签；
  - 不提供“匿名开始/跳过注册”入口（不改变 M3 无本地凭证必须注册/登录才能进入游戏的规则）。
- **记忆与持久化**：用户点击任一按钮关闭提醒后写入 localStorage 标记（只存布尔/标记，不存任何账号/密码）；之后刷新或退出登录再回到 auth 不再自动弹出。localStorage 不可用（隐私模式/异常）时降级为内存/本次会话只弹一次，不得报错阻断。不得写入/修改游戏存档 state（不新增 flags，旧存档兼容）。
- **不改变**：注册/登录接口、校验规则、限流、存档/恢复、密码不落盘/不打印等既有约束。
- 测试：更新/新增 AuthScreen/App 相关测试（首次显示、点击去注册/去登录、已看过不再显示、已登录不显示、localStorage 不可用降级、SSR 渲染）。

### 20.2 验收增量

1. 全新浏览器打开游戏：Loading 后先出现注册提醒弹窗；点【去注册】进入默认注册页签；点【已有账号，去登录】切到登录页签。
2. 关闭过提醒后刷新不再自动弹；已登录用户/自动恢复会话不弹。
3. 全量 typecheck/test/build 通过；不引入答案/隐私泄露。

### 20.3 检测与遗留（2026-12-20）

- T-445 检测：P0 0 / P1 0 / P2 2；BUG-445-01（点击弹窗正文/遮罩后焦点落到 body，Esc/Tab 循环失效）已由 T-446 修复（document 级 keydown + focusin 兜底 + 底层窗口 inert + 遮罩 mousedown 处理），T-447 复检通过（P0/P1/P2 均 0）。
- **BUG-445-02（P2，已知遗留）**：测试环境为 node（无 jsdom/RTL），提醒按钮点击/焦点/键盘交互仅通过纯函数、SSR 与静态审阅验证，未做真实 DOM 自动化；人工验收可在浏览器中确认 Esc/Tab/点击空白后的焦点行为。

---

## 21. 煤球提示体系升级 + 暗号「今天是周一」攻略答案与解析（2026-12-21 用户需求）

> 用户需求：煤球的提示使用暗号「今天是周一」可以获得该环节的攻略答案和解析；顺便有点煤球的个性化语言；现有提示有点没逻辑、零散。已确认：① 暗号三章通用；② 每次用暗号看当前环节答案计入提示次数（`stats.hintsUsed +1`，影响成就/结局档位）；③ 玩家通过“闲聊时偶尔暗示”得知暗号；④ 第一、二章全部 22 条提示重写为有逻辑顺序 + 煤球口吻，暗号答案与解析也统一煤球口吻。

### 21.1 暗号与接口契约

- **暗号**：`今天是周一`。服务端校验前归一化：NFKC → trim → 去空白与中英文标点 → 允许可选前缀 `暗号/口令/暗语` 及冒号 → 允许句末语气词 `喵/啦/呀/吧/啊/嘛/哦/！` 等 → 必须等于 `今天是周一`；否则 `403 INVALID_CODE`（`{ error: { code: "INVALID_CODE", message: "暗号不对。再想想，喵。" } }`），不返回任何答案信息。
- **新接口**：`POST /api/agent/walkthrough`
  - 请求体：`{ "chapterId": string, "code": string, "progress": { "solvedPuzzles": string[], "flags": Record<string, unknown> } }`
    - `progress.flags` 允许 JSON 值（boolean/number/string/string[]/小对象如 `newsClues`、`workLogsRead`、`hintLevels`），服务端校验：请求体 JSON ≤ 8KB、`solvedPuzzles` ≤ 200 项且每项 ≤ 64 字符、`flags` 键数 ≤ 100；超限/类型错误 → `400 INVALID_REQUEST`。
    - 未知 `chapterId` → `404 CHAPTER_NOT_FOUND`。
    - 限流：20 次/分钟/IP → `429 RATE_LIMITED`（复用 `middleware/rateLimit.ts` 模式，受 `RATE_LIMIT_DISABLED` 控制）。
  - 成功响应 `200`：
    ```json
    {
      "matched": true,
      "chapterId": "chapter-01",
      "complete": false,
      "segment": { "id": "wt-owner-password", "title": "林工的主账户密码", "where": "访客桌面 → 林工账户登录界面", "answer": "0713hello-world（或 0713 hello-world）", "explanation": ["...", "..."] },
      "total": 10,
      "remaining": 10
    }
    ```
    - 按该章 `walkthrough` 数组顺序取第一条“尚未完成”的环节返回（`remaining` = 含当前在内尚未完成的条数；`total` = 总条数）。
    - 所有环节均完成时：`{ matched: true, chapterId, complete: true, segment: null, total, remaining: 0 }`。
  - 不记录/打印 `code` 或 `progress`；接口响应可含答案（功能本身），但 `GET /api/chapters/:id/content` 仍必须完全不含 `walkthrough` 字段（脱敏删除整个 `walkthrough`）。
- **内容 schema**：章节顶层新增服务端专用 `walkthrough` 数组；每条 `{ id, title, where, answer, explanation: string[] }`（`explanation` 2–5 条，煤球口吻、讲清“线索在哪 → 怎么推出 → 答案怎么填”）。`contentService` 校验（id 唯一非空、title/where/answer 非空字符串、explanation 非空字符串数组），`sanitizeService.sanitizeChapter` 删除整个 `walkthrough`。

### 21.2 各章 walkthrough 条目与完成判定（顺序 = 主流程逻辑顺序）

服务端按 `progress.solvedPuzzles` 与 `progress.flags` 判定每条是否完成（与 `client/src/agent` 进度谓词等价；flag 为 `true` 或对应 puzzle 已解即完成，特殊条目见下）：

- **chapter-01**（10 条，顺序同 `HINT_ORDER`）：
  1. `wt-owner-password`（`ownerUnlocked` | `pz-owner-password`）
  2. `wt-mysql-login`（`mysqlLoggedIn` | `pz-mysql-login`）
  3. `wt-mail-login`（`mailBoxOpened` | `pz-mail-login`）
  4. `wt-encrypted-memo`（`encryptedMemoUnlocked` | `pz-encrypted-memo`）
  5. `wt-mail-send`（`mailReplySent` | `pz-mail-send`）
  6. `wt-site-login`（`siteAdminLoggedIn` 或 `pz-site-admin-login` **且** `siteZhouLoggedIn` 或 `pz-site-zhou-login`）
  7. `wt-ddos`（`ddosStopped` | `pz-ddos-stop`）
  8. `wt-capture`（`packetCaptured`）
  9. `wt-zhou-mail`（`zhouMailOpened` | `pz-zhou-mail-login`）
  10. `wt-commit-forge`（`commitForgedFound` | `pz-commit-forge`）
- **chapter-02**（12 条，顺序同 `CH2_HINT_ORDER`）：
  1. `wt-recycle`（`memoRestored` | `pz2-recycle-name`）
  2. `wt-zip`（`zipOpened` | `pz2-zip-password`）
  3. `wt-log-gap`（`logGapSolved` | `pz2-log-gap`）
  4. `wt-ghost-entry`（`ghostEntryFound` | `pz2-ghost-entry`）
  5. `wt-duty`（`dutySolved` | `pz2-duty-table`）
  6. `wt-2026-search`（旧闻收藏数 ≥ `webSearch.gate.requiresCollected` 长度（缺省 4），或 `passphraseAccepted`、`returnedToZhou` 任一为真）
  7. `wt-2026-source`（`viewedZhouyiLog` 为真，或 `passphraseAccepted`、`returnedToZhou` 任一为真）
  8. `wt-passphrase`（`passphraseAccepted` | `pz2-passphrase` | `returnedToZhou`）
  9. `wt-shadow`（`shadowLoggedIn` | `pz2-shadow-account` | `downloaded:handover.part1`）
  10. `wt-access-card`（`cardIdentified` | `pz2-access-card`）
  11. `wt-merge`（`handoverMerged`）
  12. `wt-cleanup`（`filesRescued`）
  - 注：`newsClues` 兼容对象 `{ "news-1": true }` 与数组 `["news-1"]`；`downloaded:handover.part1` 为 flag 键名本身。
- **chapter-03**（12 条，按流程顺序）：
  1. `wt3-login`（`chenLoggedIn` | `pz3-boot`）
  2. `wt3-zip-session`（`sessionOpened` | `pz3-zip-session`）
  3. `wt3-vss`（`vssRestored` | `pz3-vss`）
  4. `wt3-diff`（`filterDiffed` | `pz3-diff`）
  5. `wt3-pivot`（`pivotFound` | `pz3-pivot`）
  6. `wt3-forgery`（`forgeryFound` | `pz3-forgery`）
  7. `wt3-receipt`（`realExportFound` | `pz3-receipt`）
  8. `wt3-signature`（`signatureFound` | `pz3-signature`）
  9. `wt3-outlook`（`outlookRepaired`）
  10. `wt3-drawer`（`drawerOpened`）
  11. `wt3-audit`（`chainBuilt` | `pz3-audit`）
  12. `wt3-bridge`（`submitted` | `pz3-bridge`）

> 注：若 `solvedPuzzles`/`flags` 缺失或为空，视为全部未完成，返回第 1 条（从第一关开始给，合理）。

### 21.3 提示内容重写（chapter-01 10 条 + chapter-02 12 条）

- hint id、条数、顺序（`HINT_ORDER` / `CH2_HINT_ORDER`）与 `steps` 结构（字符串数组）保持不变；每条固定 3 级（`steps.length = 3`）。
- 每级形成递进逻辑链：**第 1 级 看哪里/该往哪个方向想 → 第 2 级 找到什么线索、怎么拼 → 第 3 级 怎么用/几乎给出答案**；同一提示三级前后呼应，不要三条互不相干的零散提示。
- 全部用煤球（黑猫）口吻：短句、自然、可带“喵/本猫/我”等少量个性化语气词，但线索信息准确、不编造游戏内不存在的线索、不出现真实机构/品牌；第 3 级不得比现有提示更直接泄露答案（保持既有“最后一级接近答案”的尺度，不新增完整答案明文；不得出现红线词：致敬/英雄/奉献/不会被忘记/国家不会忘记/旗帜/宣誓/敬礼/蜡烛/纪念碑/抓了/判了/牺牲/篡改/伪造证据/栽赃/记住她/不要忘记/胜利）。
- 提示回复的既有格式与 `revealHint` 计数方式不变（`hintsUsed +1`、`flags.hintLevels`）。
- 第三章不新增普通 hints（保持空数组与“不给提示”设定），新增暗号 walkthrough 作为攻略通道。

### 21.4 前端与 agent 行为

- **API/状态（frontend-engineer）**：
  - `client/src/api/types.ts` 新增 `WalkthroughSegment` / `WalkthroughProgress` / `WalkthroughRequest` / `WalkthroughResponse`；`client/src/api/client.ts` 新增 `resolveWalkthrough(request, signal?)` → `POST /api/agent/walkthrough`（复用 `request`，无需玩家 token）。
  - `gameStore` 新增 `recordHintUsed: () => boolean`：当前章节 `stats.hintsUsed +1`（不碰 `hintLevels`、不碰其他字段），立即持久化；无 state/无当前章节返回 false。
- **agent（agent-engineer，仅 `client/src/agent/**`）**：
  - 暗号触发：自由输入包含 `暗号/暗语`，或匹配 `/今天是周[一二三四五六日天]/`（或归一化后含 `今天是周一`）即视为暗号请求（不单独以“口令”二字触发，避免与第二章 2026 口令对话冲突）；**必须排在第二章“沉默（周一是谁）”之后、第二章 2026 口令校验之前**，不经过口令/意图/LLM/wrongAttempts/flags。
  - 调 `resolveWalkthrough({ chapterId, code: 原始输入, progress: { solvedPuzzles, flags } })`：
    - `complete=false` 且有 `segment`：煤球口吻展示 `title / where / answer / explanation`，并调用 `recordHintUsed()` 计一次提示；每次请求成功返回 segment 都 +1。
    - `complete=true`：回复“这一章环节都走完了”类煤球台词，不计数。
    - `403 INVALID_CODE`：煤球口吻“暗号不对”类回复，不计数、不写任何状态；`429`：慢一点；网络错误：连不上，稍后再试；均不得回退到普通意图去调 LLM/口令。
    - 暗号请求失败不得影响后续正常对话。
  - 闲聊偶尔暗示：在「聊聊这台电脑」快捷按钮、`lore` 意图与闲聊兜底（非提示/非目标/非索要答案）的回复中，按轮换序号每 4 次（`loreIndex % 4 === 3`）追加一条暗号暗示（文案煤球口吻，提到“今天是周一”、说明会给出当前环节答案和解析、会记一次提示；三章通用，含第三章）。提示/目标/索要答案回复不追加暗号暗示。
  - 回复格式与措辞（可由 agent 工程师定稿，但需信息完整、煤球口吻）：如 `喵，这一环我给你摆出来——\n「{title}」\n该看哪：{where}\n答案：{answer}\n为什么：\n· ...\n（记一次提示哦，喵。）`

### 21.5 验收增量

1. 三章任意环节对煤球说「今天是周一」（含“暗号：今天是周一”等变体）→ 返回当前待解环节的答案 + 解析，`stats.hintsUsed` +1；已解出的环节自动跳过到下一个；全部完成时提示已走完不计数。
2. 暗号错误回复“暗号不对”，不计数、不写 flags、不算 wrongAttempts；第二章 2026 场景不会被误当口令扣错。
3. 第一、二章 22 条提示全部重写为有递进逻辑的 3 级 + 煤球口吻；id 与顺序不变。
4. 闲聊第 4 次起偶尔出现暗号暗示；提示/索要答案回复不主动提暗号。
5. `GET /api/chapters/:id/content` 与 `client/dist` 不含任何 `walkthrough`/新增答案明文；服务端校验/脱敏/限流测试通过；typecheck/test/build 全通过。

### 21.6 检测与修正记录（2026-12-21）

- T-451 检测通过（P0 0 / P1 0 / P2 3，真实接口联调/限流/脱敏/计数/优先级/闲聊暗示均符合契约）。
- T-452 修正：BUG-451-01（access-card 文案不再编造门禁记录备注）、BUG-451-02（cleanup 文案用桌面名 `名单.md`）、BUG-451-03（hint-passphrase 与 wt-passphrase explanation 不再整句重合）；并按用户确认修正既有排班表样例：`值班表.xls` 起始改为 **10-01 由林工当值**，样例 10-01～10-15 重排为 林工→小陈→赵明→周工→林工→小陈→赵明→周工→林工→小陈→赵明；严格推算 10-16 周工 → 10-17 林工 → 10-20 小陈 → **10-21 赵明** ✓（名单顺序、规则、答案“赵明/赵组长”、批注与 2026 新闻不变；hint-duty / wt-duty 同步）。
- T-453 修正：客户端暗号触发先 NFKC+trim 再去空白（含全角空格）再判断，兼容“今 天 是 周 一”等写法；沿用“今天是周X（含周二）均视为暗号请求、由服务端回暗号不对”的既有行为（错暗号不计数、不写状态、不调 LLM/口令）。

---

## 22. 手机端适配（横屏优先 + 完整触屏交互，2026-12-21 用户需求）

> 用户反馈：“适配一下手机端，手机打开将手机横屏展开的有点奇怪”。已确认：① **只修横屏**：手机横屏时窗口铺满可用区域（铺满宽高、不超出屏幕），桌面/窗口/图标/任务栏/弹窗/小游戏内部做紧凑适配、文字保持真实字号可读，像在手机上玩同一个桌面游戏；② 竖屏**不加**旋转提示，仅保证页面不崩、不出现横向溢出；③ 完整触屏适配（单击打开、长按菜单、拖拽、触摸拖动等）；④ 范围覆盖全部流程（登录/注册提醒、三章、黑客小游戏/入侵程序、结局层、结算排行榜、黑猫对话）。

### 22.1 设备判定与全局外壳

- 新增纯函数模块（如 `client/src/lib/mobile.ts`）：判定触屏设备（`(pointer: coarse)` 或 `navigator.maxTouchPoints > 0`）、手机横屏（触屏且 `width > height` 且 `height <= 600` 或 `width <= 1000`）、手机竖屏（触屏且 `height > width`）；SSR/无 window 安全。桌面端（鼠标/无触屏）判定为 false，行为必须完全不变。
- 全局外壳（App 顶层或独立 hook/组件）：
  - 维护视口 CSS 变量（如 `--xp-vh` / `--xp-vw`，基于 `window.visualViewport?.height ?? window.innerHeight` 与 `resize`/`orientationchange` 更新），供全屏覆盖层与弹窗使用 `100dvh` 等价高度；`client/index.html` viewport 增加 `viewport-fit=cover`、`interactive-widget=resizes-content`（不设置 user-scalable=no 禁止缩放）。
  - 在 `document.documentElement` 上打 class（如 `is-touch`、`is-mobile-landscape`、`is-mobile-portrait`），供 CSS 精准命中；清理时恢复。
  - 安全区：使用 `env(safe-area-inset-*)` 避免刘海/圆角遮挡任务栏、开始菜单、关闭按钮。
  - **竖屏**：不加旋转提示/遮罩；页面仅需不横向溢出、主要弹窗/登录可滚动可用（次要目标）。
- **手机横屏布局原则**：
  1. 窗口不得超出视口：`uiStore.openAppWindow`/`openFile` 等在手机横屏下把窗口尺寸限制到桌面区域（宽高各留小边距）并自动最大化（或等效铺满）；`WindowFrame` 最大化即填满桌面区域（任务栏上方）；窗口还原/最小化/关闭/拖动照常可用；窗口拖动边界使用动态视口尺寸。
  2. 所有全屏覆盖层（登录/注册提醒/黑客控制台/入侵程序/黑屏转场/DDoS/结局层/结算弹窗/通道终端/档案屏）适应横屏小高度（约 320–430px 高、640–930 宽）：不裁切关键按钮，主体内容区内部可滚动（`overflow: auto` + `-webkit-overflow-scrolling: touch`），不出现页面级横向滚动；字号保持 ≥12px 可读（不要整屏等比缩小到看不清）。
  3. 内部多栏/多列布局在窄屏横向下仍要“横向显示完全”：可压缩侧栏/间距、列宽自适应或局部横向滚动（如 CSV 大表格只在表格容器内横向滚动），不得把按钮/输入框挤出屏幕外。
  4. 触屏可点区域：主要按钮、标题栏按钮、图标、列表项、菜单项在触屏下最小约 34–36px 高；桌面图标保持适当间距。
  5. 输入框聚焦时（`focusin`）确保输入框滚动到可视区域、不被虚拟键盘/窗口边缘遮挡（尽量做 `scrollIntoView({block:"center"})` 或等效；弹窗表单可滚动）。

### 22.2 触屏交互

- **桌面图标（DesktopIcon/Desktop）**：
  - 触屏上：**单击（tap）即打开**（桌面鼠标仍保持双击打开；键盘 Enter 不变）；长按约 500ms 弹出右键菜单（属性/还原/取消删除/合并提示等，由既有 `onContextMenu` 逻辑复用）；保留选中态。
  - **拖拽**：HTML5 Drag & Drop 在触屏不可用，需在触屏上用 Pointer Events 实现拖拽图标到目标图标（`elementFromPoint` 或目标 rect 命中 + dragOver 高亮）：支持 `handover.part1`↔`handover.part2` 合并、清理倒计时中把 `名单.md`/`card_0203.jpg` 拖到 `A: 软盘` 图标；松手调用既有 `handleIconDrop`；拖拽阈值约 8–10px，拖动中阻止页面滚动（`touch-action` 处理）；tap / 长按 / 拖拽三者不互相误触（移动超过阈值取消长按/点击）。
- **文件资源管理器（FileExplorer）列表**：触屏上单击行即打开/进入（桌面鼠标仍单选、双击打开）；长按行弹出右键菜单；右键菜单触屏定位在手指/图标附近并自动适配视口。
- **右键菜单（ContextMenu）**：Portal 渲染，宽度/高度按当前视口适配（含触屏小屏），菜单过长时可滚动，项高在触屏下 ≥36px；点击菜单外/Esc 关闭保持。
- **窗口**：标题栏拖动使用 Pointer Events（触屏可用，`touch-action: none` 已存在）；触屏下标题栏按钮（最小化/最大化/关闭）加大可点区域；最大化后填满桌面区。
- **悬停类线索与提示**：所有依赖 `:hover`/鼠标悬停才出现的信息必须在触屏可触发——如第三章档案屏涂黑处浮字改为/同时支持点击或长按切换显示（再次点击/点别处收起，不被裁剪）；图片/放大镜/对比/签名热点等已有 Pointer 逻辑需确认触屏可用且 `touch-action: none`、处理 `pointercancel`；不得存在只有鼠标能完成的谜题步骤。
- **黑猫（agent）**：可触摸拖动；横屏小屏下面板/气泡不超出视口、可滚动，输入框聚焦时不被键盘遮挡（由 agent-engineer 处理 `client/src/agent/**`）。
- **触屏限时放宽（2026-12-21 用户确认）**：仅触屏设备（`isTouchDevice`）上，黑客控制台（`HackerConsole`）与入侵程序（`HackIntrusionConsole`）的有效限时 = 配置 `timeLimitSec × 1.5`（如 20s→30s、30s→45s、45s→67.5s，向上取整到 0.5s 或整秒均可，但需用同一纯函数计算并测试）；扣时惩罚（3s/5s）保持不变；桌面端保持原配置值。deadline 计时继续按真实时间结算；测试需覆盖触屏/非触屏换算与超时判定。
- **外发通道触屏辅助键（2026-12-21 用户确认）**：仅触屏设备上，第三章 `Chapter3Bridge` 的终端手抄输入框下方显示一排可点按键【A】【B】【C】【D】【+】【退格】【清空】，点击追加/删改输入（不支持粘贴，输入校验与格式错误提示不变）；桌面端不显示（或保持纯键盘手抄）。
- **输入与键盘**：输入框/文本域在触屏上正常弹出键盘；终端/通道手抄等输入框聚焦可见；金额/日期等普通文本即可。iOS 聚焦 <16px input 会放大页面 → `@media (pointer: coarse)` 下输入控件 font-size ≥16px；聚焦时把输入框滚入窗口/弹窗可视区。**终端（Terminal）**：触屏下必须有可见的【↵ 执行】提交按钮（等价 Enter，busy 禁用），可选 ↑/↓ 历史按钮；密码模式点击/触摸整行聚焦隐藏输入框并给出提示；输出区 ASCII 表格/长行在手机横屏下保持对齐、仅在终端内部横向滚动（不撑破窗口/页面）；其余输入（DDOS、通道终端、登录、邮箱、搜索、CSV 等）确保有可见提交按钮。
- **开机自检 BootScreen（2026-12-21 用户反馈补充）**：桌面端仍仅 Enter 逐行推进；**触屏设备上必须可触摸推进**——点击画面任意位置或显示可见的【点击继续 / 点击进入登录 / 点击返回桌面】按钮，每次只推进一行（不可一键跳过），提示文案在触屏上改为“点击屏幕继续…”类；外接键盘 Enter 仍可用。排查其它仅键盘 Enter 才能推进的环节（登录/DDOS/通道终端均为表单可提交，若无遗漏即可）。

### 22.3 分工与范围

- **T-455 frontend-engineer（核心外壳 + 桌面/窗口/常用应用/登录）**：`client/index.html`；`client/src/lib/mobile.ts`(+test)；全局外壳 hook/组件；`client/src/styles/{base,desktop,apps,shell,settlement(仅登录/注册提醒部分),tokens}.css`；`Desktop/DesktopIcon/WindowFrame/WindowManager/Taskbar/StartMenu/*Dialog/MergeOverlay`、`uiStore.ts`、`FileExplorer/TextViewer/ImageViewer/Terminal/MailClient/Browser/Notepad/WorksheetApp/ProgramWindow/WhiteCatApp/RepoView/WebSearchView`、`ContextMenu`、`Modal`、`AuthScreen/LoginScreen/ChenLoginScreen/BootScreen`、`CleanupWindow`、`lib` 中相关交互逻辑与测试。
- **T-456 frontend-engineer（特殊全屏/结局/小游戏/结算，T-455 完成后）**：`client/src/styles/{hacker,chapter2,chapter3,settlement(其余部分)}.css`；`HackerConsole/HackIntrusionConsole/DdosAttackOverlay/GlitchTransition/ReturnTransition/ReenterTransition/MountImageOverlay/Chapter3Apps/Chapter3Audit/Chapter3Archive/Chapter3Bridge/Chapter3Finale/Chapter3EndingFlow/Chapter3CatCross/SettlementOverlays/FinalSettlementOverlay/ChapterSettlementOverlay/LeaderboardView/LeaderboardBoard/Wallpaper`；逐项触屏与横屏适配、悬停线索、自动适配。
- **T-457 agent-engineer**：`client/src/agent/**`（`BlackCatAgent/agent.css/position` 等）横屏小屏与触屏适配、键盘避让。

### 22.4 验收增量

1. 桌面端（鼠标/无触屏）行为与外观不变（双击/右键/拖拽/悬停均保持）。
2. 手机横屏（约 844×390、812×375、667×375 及平板横屏）：进入游戏无横向溢出；窗口铺满/不超屏；登录/注册提醒、三章桌面、文件/文本/图片、邮件、浏览器、终端、黑客控制台、入侵程序、导出记录/审批单/档案屏/通道、2026 结局桌面与搜索、结算/排行榜、黑猫对话均可操作并横向完整显示；关键按钮可点、文字可读。
3. 触屏交互：桌面图标单击打开、长按菜单、拖拽合并与清理到软盘；文件列表单击打开/长按菜单；档案屏涂黑可点出浮字；放大镜可触摸拖动并点击确认；窗口可触摸拖动；输入框聚焦不被键盘遮挡。
4. 手机竖屏不崩、无横向溢出（不加旋转遮罩）。
5. 测试：新增纯函数/SSR 测试（设备判定、长按/拖动状态机、视口适配计算等）；`npm run typecheck`、`npm test`、`npm run build` 全通过。

---

## 23. 账号邮箱找回密码 + 注册自动登录确认（2026-12-21 用户需求）

> 用户需求：“注册后自动登录，如果出现忘记密码，用邮箱进行验证重置”。已确认：① **注册选填邮箱**（未填邮箱的账号含旧账号忘记密码时无法自助重置；提供登录后“账号与邮箱”绑定/修改入口）；② **6 位邮箱验证码**；③ 重置成功后**自动登录**进入游戏。（现状确认：注册成功后已是自动登录进入游戏，本次保持该行为，注册表单新增选填邮箱字段。）

### 23.1 数据与隐私

- `accounts` 表新增可空列：`email TEXT`（trim 后原样，用于展示）、`email_lower TEXT`（小写用于比对）。启动时幂等迁移（`PRAGMA table_info(accounts)` 检查缺列再 `ALTER TABLE`；旧库/旧账号 email 为 NULL 保持兼容）。
- 新表 `password_reset_codes`（每账号至多一条有效记录）：`username_lower TEXT PRIMARY KEY`、`code_salt TEXT`、`code_hash TEXT`、`expires_at INTEGER`（毫秒时间戳）、`attempts INTEGER NOT NULL DEFAULT 0`、`created_at INTEGER`。验证码只存哈希（随机盐 + SHA-256），不存明文；成功后删除记录。
- **隐私**：账号邮箱仅存于 `accounts` 表用于找回密码与账号展示，**不得**返回在公开接口（排行榜/章节/结算/其他玩家）、存档 state、localStorage/sessionStorage、日志或 console 中；仅“本人 Bearer 鉴权”的 `GET /api/accounts/:playerId/email` 返回自己的邮箱。与既有“线索邮件不落库”约束互不影响。
- 验证码邮件：通过既有 SMTP 服务发送（新增 `MailService` 通用发信方法，如 `sendPasswordResetCode(to, { username, code, expiresMinutes })`）；主题与正文中文、不含真实机构/品牌；不打印收件邮箱、验证码或正文。SMTP 未配置 → `503 MAIL_NOT_CONFIGURED`；发送失败 → `502 MAIL_SEND_FAILED`。

### 23.2 接口契约

所有响应不含明文验证码；不记录/打印验证码、邮箱、密码。

1. **`POST /api/accounts/register`（扩展）**：请求体 `{ username, password, email? }`；`email` 可省略/空字符串（→ NULL）或合法邮箱（trim 后 ≤254 字符、基本格式 `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`）；非法邮箱 → `400 INVALID_EMAIL`（"邮箱格式不正确"）。成功响应不变 `201 { playerId, token, username }`。**注册成功即自动登录**（既有前端行为保持）。
2. **`POST /api/accounts/password-reset/request`**：
   - 请求体 `{ username, email }`；类型/格式不合法 → `400 INVALID_REQUEST` 或 `INVALID_EMAIL`。
   - 先检查 SMTP：未配置 → `503 MAIL_NOT_CONFIGURED`（不依赖账号是否存在）。
   - 查账号（`username_lower`）且 `email_lower === email.toLowerCase()`：
     - 不匹配/无此账号/未绑定邮箱/同一账号 60 秒冷却内重复请求：**不发信、不报错**，统一返回 `200 { ok: true, message: "如果账号信息匹配，验证码已发送到绑定邮箱" }`（不泄露账号/邮箱是否存在；冷却内不刷新旧验证码）。
     - 匹配且可发送：生成 6 位数字验证码（`crypto.randomInt`），10 分钟有效，UPSERT `password_reset_codes`（覆盖旧码、attempts=0），发送邮件；发送失败 → `502 MAIL_SEND_FAILED`；成功 → `200 { ok: true, message: "如果账号信息匹配，验证码已发送到绑定邮箱" }`。
   - 限流：`accounts:password-reset-request` 5 次 / 10 分钟 / IP → `429 RATE_LIMITED`。
3. **`POST /api/accounts/password-reset/confirm`**：
   - 请求体 `{ username, code, newPassword }`；类型错误 → `400 INVALID_REQUEST`；密码规则同注册（6–64 字符）→ 非法 `400 INVALID_PASSWORD`；验证码非 6 位数字按错误码处理。
   - 查 `password_reset_codes`（username_lower）：不存在 / 已过期（>10 分钟）/ 尝试次数 ≥5 / 哈希不匹配 → 若有记录则 attempts+1（达到 5 删除记录）；统一返回 `400 INVALID_CODE`（"验证码错误或已过期"），不区分原因。过期记录可删除。
   - 校验通过：更新 `accounts.password_hash/password_salt`（新 scrypt 哈希+新随机盐）；删除验证码记录；**轮换该玩家 `players.token`**（旧会话失效）；返回 `200 { playerId, token, username }`（与 login 相同结构，供前端自动登录；token 为轮换后的新 token）。
   - 限流：`accounts:password-reset-confirm` 10 次 / 10 分钟 / IP → `429 RATE_LIMITED`。
4. **`GET /api/accounts/:playerId/email`**（Bearer 鉴权，同玩家接口）：返回 `200 { username, email: string | null }`；鉴权失败 401/404 语义同现有玩家接口。
5. **`PUT /api/accounts/:playerId/email`**（Bearer 鉴权）：请求体 `{ email }`；格式非法 → `400 INVALID_EMAIL`；成功更新 email/email_lower，并删除该账号未使用的验证码记录（旧验证码作废），返回 `200 { ok: true, email }`。仅触屏/私密不外泄，不写日志。
6. 限流桶扩展：`rateLimit.ts` 新增 2 个桶——`accounts:password-reset-request`（5 次/10 分钟/IP）与 `accounts:password-reset-confirm`（10 次/10 分钟/IP），app.ts 路由匹配与 `RATE_LIMIT_DISABLED`/`TRUST_PROXY` 行为一致；不削弱现有桶。

### 23.3 前端

- **注册页**：新增选填“邮箱（用于找回密码）”输入；非空时格式校验；提交时传给 `registerAccount(username, password, email?)`；成功仍自动登录进入游戏（现有流程不变）。不把邮箱写入 localStorage/state/console。
- **忘记密码**：
  - 登录页提供【忘记密码？】入口 → 进入找回密码面板（可返回登录）；两步：
    1. 用户名 + 绑定邮箱 → 【发送验证码】→ 显示通用提示“如果账号信息匹配，验证码已发送到绑定邮箱”；重发按钮 60 秒倒计时；
    2. 验证码（6 位数字，inputMode="numeric"）+ 新密码 + 确认新密码 → 【重置密码并登录】；
  - 成功后用返回 session 自动登录并加载/恢复存档进入游戏（与登录成功流程一致：写本地凭证、清除表单内存密码）；失败按错误码提示（INVALID_CODE/INVALID_PASSWORD/INVALID_EMAIL/429/503/502/网络）；旧密码立即失效；连续错误/限流有清楚提示。
  - 验证码只存在于表单内存；不写 localStorage/sessionStorage/console/state。
  - 手机适配（§22）：输入框 16px 防缩放、按钮可点、聚焦可见、横屏不溢出（若 T-455 尚未落地需自行保证基本可用）。
- **账号与邮箱（已登录）**：开始菜单新增【账号与邮箱】入口 → 弹窗显示当前用户名与已绑定邮箱（或“未绑定”）、输入框 + 【绑定/修改邮箱】按钮（调用 PUT，成功后刷新显示并提示；未绑定提示“绑定后可通过邮箱找回密码”）；不显示密码；不写入 state/存档。
- **API/store**：`client/src/api/types.ts`、`client.ts` 增加上述接口函数与类型；gameStore `registerAccount(username, password, email?)` 扩展、新增 `confirmPasswordReset(username, code, newPassword)`（成功写本地凭证并 resume，返回 `AuthActionResult`）；`getAccountEmail/updateAccountEmail` 可由组件调用 API 辅助。
- 测试：后端覆盖请求/确认全流程（成功、错码、过期、5 次作废、60s 冷却不重发、未匹配统一 200 不发信、无效邮箱、SMTP 未配置/失败、token 轮换、旧码作废、邮箱绑定/读取鉴权、限流、不泄露）；前端测试覆盖注册带邮箱参数、忘记密码校验/按钮/成功自动登录、账号邮箱弹窗、隐私不落盘；typecheck/test/build 全通过。

### 23.4 验收增量

1. 注册页可填选填邮箱，注册成功直接自动登录进入游戏；不填邮箱也能正常注册。
2. 登录页【忘记密码？】→ 输用户名+绑定邮箱 → 收 6 位验证码邮件 → 输验证码+新密码 → 自动登录进入游戏；旧密码失效。
3. 未绑定邮箱/信息不匹配仍返回通用提示；错码/过期提示“验证码错误或已过期”；未绑定邮箱的旧账号先登录后在【账号与邮箱】绑定邮箱即可使用找回。
4. 邮箱只存 DB accounts 表，不出现在公开接口/存档/日志/localStorage/console。

### 22.5 检测与修复记录（2026-12-21）

- T-460 集成检测（§22+§23）：P0 0 / P1 3 / P2 2；T-461 修复：忘记密码请求期间 busy 防连点、手机横屏以实际桌面区（扣安全区/任务栏）计算窗口还原与拖动边界、2026 结局层安全区、桌面端不写内联 CSS 变量、终端触屏仅输入行聚焦。
- T-462 复检通过并发现既有项：2026 横屏开始菜单被任务栏 overflow 裁剪（BUG-462-01）、触屏终端激活/mode 变化仍自动聚焦（BUG-462-02）；T-463 修复（开始菜单移出任务栏为 .xp-desktop-2026 直属子元素；触屏跳过自动聚焦），T-464 复检通过并发现 Tab 顺序回归（BUG-463-01）；用户批准第 3 轮：T-465 修复（菜单打开聚焦首项、Esc 关闭并归还开始按钮焦点），T-466 复检通过并发现离开桌面菜单未收起边缘（BUG-466-01）；用户批准第 4 轮：T-467 修复（离开 desktop 自动收起开始菜单），**T-468 最终复检通过（P0/P1/P2 均 0）**。
- 已知限制：手机端视觉/触控/键盘焦点行为基于纯函数、SSR、CSS 尺寸推算与只读审查验证，未做真机/浏览器自动化渲染；建议真机回归（844×390、812×375、667×375，safe-area 44/44/21）。

### 23.5 检测与修复记录（2026-12-21）

- T-460 对 §23 后端/前端检测：后端迁移/注册可选邮箱/找回密码全流程/邮箱绑定/token 轮换/限流/隐私均通过真实联调与测试；前端唯一缺陷 BUG-460-01（忘记密码请求期间 busy 未生效）已由 T-461 修复并经 T-462 复检通过。
- 最终验证：server 17 文件 372 项、client 92 文件 1427 项、typecheck/build 全通过。
- 说明：旧版匿名玩家（无 accounts 行）在【账号与邮箱】提示账号不存在（符合契约）；2026 结局层自带开始菜单未加【账号与邮箱】入口（如需可另派单）。
