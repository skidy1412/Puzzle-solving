import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

// 背景音乐槽位：client/public/audio/bgm.mp3（用户后续提供）。
// 构建/启动时检测文件是否存在，通过 define 注入布尔常量，避免缺失时前端发起 404 请求。
const bgmFile = fileURLToPath(new URL("./public/audio/bgm.mp3", import.meta.url));
const bgmAvailable = fs.existsSync(bgmFile);

export default defineConfig({
  plugins: [react()],
  define: {
    __BGM_AVAILABLE__: JSON.stringify(bgmAvailable),
  },
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
      "/content-assets": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
