/**
 * 后端入口：解析内容目录、加载章节、初始化 SQLite、挂载应用并监听 3001。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { createAgentChatService } from "./agent/agentChatService.js";
import { parseLlmConfig } from "./agent/llmConfig.js";
import { openDatabase, resolveDbPath } from "./db/database.js";
import { loadEnvFile } from "./env.js";
import { createRateLimitOptionsFromEnv } from "./middleware/rateLimit.js";
import { createAccountService } from "./services/accountService.js";
import { createClueMailLogService } from "./services/clueMailService.js";
import { loadContentStore, resolveContentDir } from "./services/contentService.js";
import { createLeaderboardService } from "./services/leaderboardService.js";
import { createMailService, parseSmtpConfig } from "./services/mailService.js";
import { createPasswordResetService } from "./services/passwordResetService.js";
import { createPlayerService } from "./services/playerService.js";
import { createSettlementService } from "./services/settlementService.js";

/** 生产模式前端构建目录：相对 server 包根目录的 ../client/dist；可用 CLIENT_DIST_DIR 覆盖 */
function resolveClientDistDir(): string | null {
  const envDir = process.env.CLIENT_DIST_DIR;
  let dir: string;
  if (typeof envDir === "string" && envDir.trim().length > 0) {
    dir = path.resolve(envDir.trim());
  } else {
    const moduleDir = path.dirname(fileURLToPath(import.meta.url));
    dir = path.resolve(moduleDir, "../../client/dist");
  }
  return fs.existsSync(path.join(dir, "index.html")) ? dir : null;
}

function parsePort(raw: string | undefined): number | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) return null;
  return value;
}

function main(): void {
  // 0. 环境变量：加载 server/.env（已存在的 process.env 优先；不打印任何值）
  const envResult = loadEnvFile();
  console.log(
    envResult.loaded
      ? `[env] 已加载 server/.env（写入 ${envResult.appliedKeys.length} 项，已有环境变量优先）`
      : "[env] 未发现 server/.env，使用当前环境变量与默认值",
  );

  // 1. 内容目录
  const resolved = resolveContentDir();
  if (!resolved) {
    console.error(
      `[content] 找不到内容目录（已依次尝试 CONTENT_DIR、./content、../content；当前工作目录：${process.cwd()}）。启动失败。`,
    );
    process.exit(1);
  }
  console.log(`[content] 内容目录: ${resolved.dir}（解析来源: ${resolved.source}）`);

  const contentStore = loadContentStore(resolved.dir);
  console.log(
    `[content] 已加载章节 ${contentStore.chapters.length} 个：${
      contentStore.listChapterIds().join(", ") || "（无）"
    }`,
  );
  if (contentStore.errors.length > 0) {
    console.warn(`[content] 内容校验存在 ${contentStore.errors.length} 条问题（非法章节已被跳过）`);
  }

  // 2. 数据库
  const dbPath = resolveDbPath();
  const db = openDatabase(dbPath);
  console.log(`[db] SQLite 数据库: ${dbPath}`);

  // 3. 应用
  const playerService = createPlayerService(db);
  const clueMailLogService = createClueMailLogService(db);
  const accountService = createAccountService(db, playerService);
  const leaderboardService = createLeaderboardService(db);
  const settlementService = createSettlementService({
    playerService,
    contentStore,
    accountService,
    leaderboardService,
  });
  const smtpConfig = parseSmtpConfig(process.env);
  const mailService = createMailService(smtpConfig);
  const passwordResetService = createPasswordResetService(db, playerService, mailService);
  console.log(
    smtpConfig
      ? `[mail] SMTP 已配置（host=${smtpConfig.host}，port=${smtpConfig.port}，secure=${String(smtpConfig.secure)}）`
      : "[mail] SMTP 未配置（缺少 SMTP_USER/SMTP_PASS，clue-email 与找回密码邮件将返回 503）",
  );
  const clientDistDir = resolveClientDistDir();
  const llmConfig = parseLlmConfig(process.env);
  const agentService = createAgentChatService(llmConfig);
  console.log(
    llmConfig
      ? `[agent] LLM 已配置（model=${llmConfig.model}），/api/agent/chat 可用`
      : "[agent] LLM 未配置（缺少 LLM_API_KEY），/api/agent/chat 将返回 503，前端使用本地规则引擎",
  );
  // 应用级 IP 限流：默认开启；RATE_LIMIT_DISABLED=1 关闭；TRUST_PROXY=1 信任 1 跳反代
  const rateLimit = createRateLimitOptionsFromEnv(process.env);
  console.log(
    `[rate-limit] 应用级限流: ${rateLimit.disabled ? "已关闭（RATE_LIMIT_DISABLED）" : "已开启"}；trustProxy=${
      rateLimit.trustProxy ? "开（信任 1 跳 X-Forwarded-For）" : "关"
    }`,
  );
  const app = createApp({
    contentDir: resolved.dir,
    contentStore,
    playerService,
    clueMailLogService,
    mailService,
    accountService,
    passwordResetService,
    leaderboardService,
    settlementService,
    agentService,
    clientDistDir,
    rateLimit,
  });
  if (clientDistDir) {
    console.log(`[static] 生产模式：托管前端构建目录 ${clientDistDir}`);
  } else {
    console.log("[static] 未发现 client/dist：仅提供 API 与 /content-assets（开发模式由 Vite :5173 提供前端）");
  }

  const port = parsePort(process.env.PORT) ?? 3001;
  const server = app.listen(port, () => {
    console.log(`[server] 已启动: http://localhost:${port}`);
  });
  server.on("error", (error: Error) => {
    console.error(`[server] 启动失败: ${error.message}`);
    process.exitCode = 1;
  });

  const shutdown = (signal: string): void => {
    console.log(`[server] 收到 ${signal}，正在关闭...`);
    server.close(() => {
      try {
        db.close();
      } catch {
        // 忽略关闭异常
      }
      process.exit(0);
    });
    // 超时兜底，避免挂起
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main();
