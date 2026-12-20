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
- 防重复：同一 playerId 只能成功发送一次（`clue_mail_log(player_id TEXT PRIMARY KEY, sent_at TEXT NOT NULL)`，不存邮箱）；已发送过 → `409 CLUE_ALREADY_SENT`。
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
