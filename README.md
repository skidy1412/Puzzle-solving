# Puzzle-solving
一个自制小游戏，网页运行，以就电脑界面进行的解谜游戏。由林工的旧电脑引发的故事。持续更新中……
# 尘封的程序员旧电脑

浏览器端虚拟电脑解谜游戏（老式电脑复古风）。前端为 React SPA，后端为 Express API（负责答案校验、脱敏下发内容、进度存档与静态素材托管）。

## 目录结构

```
.
├─ docs/                  # 需求、约束、架构与第一章解谜设计（总工程师维护）
├─ content/               # 章节内容与素材（含答案，仅后端读取）
│  └─ chapters/chapter-01/
│     ├─ chapter.json     # 第一章内容（账号/文件/谜题/数据库/邮件/网站/提示）
│     └─ assets/          # 图片素材，经 /content-assets/chapter-01/* 暴露
├─ client/                # 前端（Vite + React + TS + Zustand）
├─ server/                # 后端（Express + TS + 内置 node:sqlite）
│  ├─ src/                # 入口、路由、服务（校验/脱敏/内容/玩家/邮件）、数据库
│  ├─ tests/              # Vitest 单元测试
│  ├─ .env.example        # 环境变量占位示例（复制为 server/.env 填写真实值，.env 不入库）
│  └─ data/               # 运行时自动生成 game.db（不入库）
├─ source/                # 用户提供的原始素材（可选）
├─ package.json           # npm workspaces 根工程与脚本
└─ .gitignore
```

## 环境要求

- Node.js ≥ 22.5（推荐 22.13+ LTS 或 24 LTS；本机 Node 25；后端使用内置 `node:sqlite`，22.5–22.12 需加 `--experimental-sqlite`）
- npm（workspaces）

## 安装

```bash
npm install
```

在仓库根目录执行一次即可安装前后端全部 workspace 依赖。

## 开发

```bash
npm run dev
```

- 后端：http://localhost:3001 （`tsx watch`，热重载）
- 前端：http://localhost:5173 （Vite，代理 `/api` 与 `/content-assets` 到 3001）

只启动后端：

```bash
npm run dev -w server
```

后端内容目录解析顺序：环境变量 `CONTENT_DIR` → `./content` → `../content`（相对 `process.cwd()`），启动时会在日志中打印解析结果；找不到则报错退出。数据库文件为 `server/data/game.db`（自动创建目录与表；可用 `DB_PATH` 覆盖，仅用于测试调试）。

## 邮件服务配置（QQ 邮箱 SMTP）

第一章现实邮箱表单提交后，后端会通过创作者的 QQ 邮箱 SMTP 向玩家填写的邮箱发送隐藏线索邮件（邮件内容取 `content/chapters/chapter-01/chapter.json` 的 `clueEmail`）。

1. 在 QQ 邮箱「设置 → 账户」中开启 SMTP 服务，获取 **SMTP 授权码**（不是 QQ 登录密码）。
2. 复制占位示例并填写真实配置（`server/.env` 已被 `.gitignore` 忽略，不会被提交）：

   ```bash
   cp server/.env.example server/.env
   ```

3. 编辑 `server/.env`：

   | 变量 | 说明 | 默认值 |
   |---|---|---|
   | `SMTP_HOST` | SMTP 服务器 | `smtp.qq.com` |
   | `SMTP_PORT` | SMTP 端口 | `465` |
   | `SMTP_SECURE` | 是否使用 TLS（`true`/`false`） | `true` |
   | `SMTP_USER` | 发件 QQ 邮箱地址 | 无（必填） |
   | `SMTP_PASS` | QQ 邮箱 SMTP 授权码（不是 QQ 密码） | 无（必填） |
   | `MAIL_FROM` | 发件人地址（可选） | 同 `SMTP_USER` |

后端启动时会自动加载 `server/.env`（不依赖当前工作目录；已存在的环境变量优先于 `.env` 中的同名项），日志只打印是否已配置，不输出任何账号、授权码或邮箱。未配置 `SMTP_USER`/`SMTP_PASS` 时服务仍可正常启动，发信接口返回 `503 MAIL_NOT_CONFIGURED`。

## 可选：小黑猫 NPC 在线对话（LLM）配置

桌面常驻的小黑猫默认使用完全离线的本地规则引擎（渐进提示、阶段指引、人设闲聊均可正常使用）。如需让自由输入对话由大模型生成，可在 `server/.env` 中配置 OpenAI 兼容的 chat completions 服务：

| 变量 | 说明 | 默认值 |
|---|---|---|
| `LLM_API_KEY` | 上游 API Key（不配置则 `/api/agent/chat` 返回 `503 LLM_NOT_CONFIGURED`） | 无 |
| `LLM_BASE_URL` | OpenAI 兼容接口的基础地址 | `https://api.openai.com/v1` |
| `LLM_MODEL` | 模型名 | `gpt-4o-mini` |

- 接口：`POST /api/agent/chat`（契约见 `docs/ARCHITECTURE.md` 3.10），请求体 `{ message, context, history }`；成功 `{ reply, source: "llm" }`，未配置 `503`，上游失败/超时/响应非法 `502`。
- 前端只发送最小上下文（章节、阶段、已解谜题、提示统计）与会话最近几条消息，不发送现实邮箱、记事本原文或答案；未配置/失败/超时自动静默降级为本地规则回复。
- 服务端日志与错误响应不会输出 API Key、上游细节或玩家消息；请勿把 `server/.env` 或密钥提交到仓库。

## 类型检查 / 测试 / 构建

```bash
npm run typecheck   # 前后端 TypeScript strict 检查
npm test            # 前后端 Vitest 单元测试
npm run build       # 先构建 client 到 client/dist，再编译 server 到 server/dist
```

仅后端：

```bash
npm run typecheck -w server
npm test -w server
npm run build -w server
```

## 生产运行

```bash
npm run build
npm start           # 等价于 npm run start -w server → node server/dist/index.js
```

后端检测到 `client/dist/index.html` 时，会静态托管前端构建产物，且非 `/api`、非 `/content-assets` 的 GET 请求回退到 `index.html`。访问 http://localhost:3001 即可打开完整游戏。`/content-assets/:chapterId/*` 由后端直接托管章节 `assets/`，不存在的素材返回 404（不会回退到 index.html）。

> Linux 云服务器（Nginx + systemd + HTTPS + 限流 + 备份）完整部署指南见 [`docs/DEPLOY.md`](docs/DEPLOY.md)。

## API 概要

完整契约见 `docs/ARCHITECTURE.md` 第 3 节（统一前缀 `/api`，错误格式 `{ "error": { "code", "message" } }`）：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 |
| POST | `/api/players` | 创建匿名玩家，返回 `playerId` 与 `token` |
| GET | `/api/players/:playerId/state` | 读取存档（Bearer Token） |
| PUT | `/api/players/:playerId/state` | 覆盖保存存档（Bearer Token，`state` 为 JSON 对象且 ≤ 256KB） |
| POST | `/api/players/:playerId/clue-email` | 向玩家现实邮箱发送隐藏线索邮件（Bearer Token，请求体 `{ "email" }`，成功 `{ "sent": true }`；同一玩家仅成功发送一次） |
| GET | `/api/chapters` | 章节列表（按 `order` 升序） |
| GET | `/api/chapters/:chapterId/content` | 脱敏后的章节内容（移除全部 `puzzles[].answer`） |
| POST | `/api/chapters/:chapterId/validate` | 校验谜题答案，请求体 `{ "puzzleId", "input" }`，响应 `{ "success": boolean }` |
| POST | `/api/agent/chat` | 小黑猫 NPC 可选 LLM 对话代理（无需鉴权；未配置 `LLM_API_KEY` 返回 `503 LLM_NOT_CONFIGURED`，上游失败 `502 LLM_FAILED`，成功 `{ "reply", "source": "llm" }`） |
| GET | `/content-assets/:chapterId/*` | 章节静态素材（映射到 `content/chapters/<chapterId>/assets/`） |

## 素材替换说明

当前 `content/chapters/chapter-01/assets/` 下素材：

| 文件 | 来源 | 说明 |
|---|---|---|
| `mysql_hint.png` | `source/解谜设计（密码admin）.png` | 用户提供的「诗谜密钥」图片，映射为 MySQL 密码提示图；为满足单张图片 ≤ 500KB 的建议，已压缩为 739×985 / 约 448KB（原始文件保留在 `source/`） |
| `group_photo.png` | 程序生成占位图（640×360 像素风） | 合影；用户提供新图后覆盖即可 |
| `debug_screenshot.png` | 程序生成占位图（640×360 像素风） | 旧截图；用户提供新图后覆盖即可 |

替换方式（任选其一）：

1. 把新素材放到 `source/`，按上表文件名对应关系复制到 `content/chapters/chapter-01/assets/`（同名覆盖）；`source/` 中文件名包含 `admin` 或 `mysql` 的图片对应 `mysql_hint.png`。
2. 直接把图片放到 `content/chapters/chapter-01/assets/` 并覆盖同名文件（推荐直接使用最终文件名，无需重启后端，刷新页面即可生效）。

`chapter.json` 中图片 `src` 形如 `/content-assets/chapter-01/group_photo.png`，只要保持文件名不变即可自动生效；如更换格式/文件名，需要同步修改 `content/chapters/chapter-01/chapter.json` 中的 `src`。

> 占位图说明：`group_photo.png`（合影）与 `debug_screenshot.png`（旧截图）目前**保留程序生成的像素风占位图**（2026-12-20 确认，游戏内可正常显示），后续可随时按上面的方式覆盖替换。

### 版权与素材授权提示（风险标注）

以下两件外部素材为项目使用者提供，**当前尚未确认可商用授权**，仅供个人学习/测试/演示使用；在公开发布或商业使用前，请取得授权或替换为无版权风险的素材：

| 素材 | 位置 | 来源/风险说明 |
|---|---|---|
| 背景音乐《Mind Heist》 | `client/public/audio/bgm.mp3`（原始文件 `source/Mind Heist - Zack Hemsey.mp3`） | 曲目为 Zack Hemsey 的作品，版权归原作者/版权方所有；需自行确认使用许可，或替换为可商用/无版权音乐（同名覆盖 `bgm.mp3` 即可，构建时会按文件是否存在自动启用） |
| 小黑猫形象图 | `client/src/agent/assets/cat.png` | 使用豆包 AI 生成并去除水印后作为游戏内常驻小黑猫形象；AI 生成素材的商用条款与去水印后的使用风险需自行确认，或替换为原创/已授权素材（同名覆盖即可） |

> 其余素材（`mysql_hint.png`、`group_photo.png`、`debug_screenshot.png` 占位图等）为项目使用者提供或程序生成；游戏内不包含真实品牌标识、真实机构名称、真实案件或真实人物。

## 安全与隐私说明

- 谜题答案与校验规则仅存在于 `content/` 与 `server/`；`GET /api/chapters/:chapterId/content` 深拷贝后移除全部 `puzzles[].answer`。
- `POST .../validate` 只返回 `{ success }`，不在响应与日志中回显输入或答案。
- 玩家现实邮箱仅用于本次发信：后端只在内存中将邮箱交给 SMTP 发送，不写入数据库、存档或日志（服务端日志不记录请求体/邮箱/凭据/邮件正文），响应也不回显邮箱；数据库仅用 `clue_mail_log(player_id, sent_at)` 记录防重复发送（不含邮箱），发送失败会释放记录以便重试。
- SMTP 配置只从环境变量 / `server/.env` 读取，不写入代码仓库；`.env` 已在 `.gitignore` 中忽略。
