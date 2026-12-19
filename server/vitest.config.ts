import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Vitest 配置：Vite 5 / vite-node 会将 `node:sqlite` 归一化为 `sqlite`，
 * 而 Vite 5 内置模块列表不含 `sqlite`（Node 25 仅支持带前缀的 `node:sqlite`），
 * 导致测试文件导入数据库模块时转换失败。这里把 `sqlite` / `node:sqlite` 别名到测试 shim。
 */
const configDir = path.dirname(fileURLToPath(import.meta.url));
const sqliteShim = path.resolve(configDir, "tests/helpers/sqliteShim.ts");

export default defineConfig({
  resolve: {
    alias: [
      { find: /^sqlite$/, replacement: sqliteShim },
      { find: /^node:sqlite$/, replacement: sqliteShim },
    ],
  },
  test: {
    include: ["tests/**/*.test.ts"],
  },
});
