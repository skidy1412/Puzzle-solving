/**
 * 极简 .env 加载器（不引入 dotenv 等依赖）。
 * 规则：
 *  - 默认读取 server 包根目录下的 .env（相对本模块所在目录解析，不依赖当前工作目录）；
 *  - 已存在的 process.env 变量优先，不会被 .env 覆盖；
 *  - 支持注释（#）、空行、可选 `export ` 前缀、单/双引号包裹的值；
 *  - 不打印任何键值内容。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** 解析 .env 文本为键值对（纯函数） */
export function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    let key = line.slice(0, eqIndex).trim();
    if (key.startsWith("export ")) key = key.slice(7).trim();
    if (!KEY_PATTERN.test(key)) continue;

    let value = line.slice(eqIndex + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

/** 解析 server 包根目录下的 .env 路径（src/env.ts 与 dist/env.js 的上两级均为 server/） */
export function resolveServerEnvPath(): string {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(moduleDir, "../.env");
}

export interface LoadEnvResult {
  loaded: boolean;
  /** 从 .env 实际写入 process.env 的键名（不含任何值，仅便于测试/调试） */
  appliedKeys: string[];
}

/**
 * 加载 .env 文件：已存在于 env 中的键保持原值；文件不存在时静默跳过。
 */
export function loadEnvFile(
  filePath: string = resolveServerEnvPath(),
  env: NodeJS.ProcessEnv = process.env,
): LoadEnvResult {
  let content: string;
  try {
    content = fs.readFileSync(filePath, "utf8");
  } catch {
    return { loaded: false, appliedKeys: [] };
  }
  const parsed = parseEnvContent(content);
  const appliedKeys: string[] = [];
  for (const [key, value] of Object.entries(parsed)) {
    if (env[key] === undefined) {
      env[key] = value;
      appliedKeys.push(key);
    }
  }
  return { loaded: true, appliedKeys };
}
