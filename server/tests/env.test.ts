import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadEnvFile, parseEnvContent, resolveServerEnvPath } from "../src/env.js";

describe("env 加载器", () => {
  it("parseEnvContent 支持注释、空行、export 前缀、引号与值中的等号", () => {
    const parsed = parseEnvContent(
      [
        "# 注释",
        "",
        "SMTP_HOST=smtp.qq.com",
        "export SMTP_PORT=465",
        'SMTP_USER="user@qq.com"',
        "SMTP_PASS='auth=code'",
        "  MAIL_FROM =  user@qq.com  ",
        "INVALID LINE WITHOUT EQUALS",
        "=empty-key",
        "1BAD=value",
        "EMPTY_VALUE=",
      ].join("\n"),
    );
    expect(parsed).toEqual({
      SMTP_HOST: "smtp.qq.com",
      SMTP_PORT: "465",
      SMTP_USER: "user@qq.com",
      SMTP_PASS: "auth=code",
      MAIL_FROM: "user@qq.com",
      EMPTY_VALUE: "",
    });
  });

  it("loadEnvFile 不覆盖已存在的环境变量，文件不存在时静默跳过", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "env-loader-"));
    try {
      const envFile = path.join(tmpDir, ".env");
      fs.writeFileSync(envFile, "SMTP_USER=from-file@qq.com\nSMTP_PASS=file-pass\nSMTP_PORT=465\n", "utf8");

      const env: NodeJS.ProcessEnv = { SMTP_USER: "from-process@qq.com" };
      const result = loadEnvFile(envFile, env);
      expect(result.loaded).toBe(true);
      expect(result.appliedKeys.sort()).toEqual(["SMTP_PASS", "SMTP_PORT"]);
      expect(env.SMTP_USER).toBe("from-process@qq.com");
      expect(env.SMTP_PASS).toBe("file-pass");
      expect(env.SMTP_PORT).toBe("465");

      const missing = loadEnvFile(path.join(tmpDir, "no-such.env"), env);
      expect(missing).toEqual({ loaded: false, appliedKeys: [] });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("resolveServerEnvPath 指向 server 包根目录下的 .env（不依赖 cwd）", () => {
    const envPath = resolveServerEnvPath();
    expect(path.basename(envPath)).toBe(".env");
    expect(path.basename(path.dirname(envPath))).toBe("server");
    expect(fs.existsSync(path.join(path.dirname(envPath), "package.json"))).toBe(true);
  });
});
