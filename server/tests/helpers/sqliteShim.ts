/**
 * Vitest 专用 shim：Vite 5 / vite-node 的 normalizeModuleId 会把 `node:sqlite` 的前缀去掉，
 * 而 Vite 5 的内置模块列表不包含 `sqlite`（Node 25 仅支持带前缀的 `node:sqlite`），
 * 导致测试转换阶段加载失败。这里通过 alias 把 `sqlite` 指到本文件，再用 createRequire 加载真实模块。
 * 仅用于测试，不影响生产代码。
 */
import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

const require = createRequire(import.meta.url);
const sqlite = require("node:sqlite") as { DatabaseSync: typeof DatabaseSyncType };

export const DatabaseSync = sqlite.DatabaseSync;
