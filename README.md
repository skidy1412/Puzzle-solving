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
│  ├─ src/                # 入口、路由、服务（校验/脱敏/内容/玩家）、数据库
│  ├─ tests/              # Vitest 单元测试
│  └─ data/               # 运行时自动生成 game.db（不入库）
├─ source/                # 用户提供的原始素材（可选）
├─ package.json           # npm workspaces 根工程与脚本
└─ .gitignore
```

## 环境要求

- Node.js ≥ 20（本机 Node 25；后端使用内置 `node:sqlite`）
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

## API 概要

完整契约见 `docs/ARCHITECTURE.md` 第 3 节（统一前缀 `/api`，错误格式 `{ "error": { "code", "message" } }`）：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 |
| POST | `/api/players` | 创建匿名玩家，返回 `playerId` 与 `token` |
| GET | `/api/players/:playerId/state` | 读取存档（Bearer Token） |
| PUT | `/api/players/:playerId/state` | 覆盖保存存档（Bearer Token，`state` 为 JSON 对象且 ≤ 256KB） |
| GET | `/api/chapters` | 章节列表（按 `order` 升序） |
| GET | `/api/chapters/:chapterId/content` | 脱敏后的章节内容（移除全部 `puzzles[].answer`） |
| POST | `/api/chapters/:chapterId/validate` | 校验谜题答案，请求体 `{ "puzzleId", "input" }`，响应 `{ "success": boolean }` |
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

## 安全与隐私说明

- 谜题答案与校验规则仅存在于 `content/` 与 `server/`；`GET /api/chapters/:chapterId/content` 深拷贝后移除全部 `puzzles[].answer`。
- `POST .../validate` 只返回 `{ success }`，不在响应与日志中回显输入或答案。
- 后端不收集玩家个人信息；玩家现实邮箱仅由前端在浏览器内存中处理，不经过任何后端接口。
