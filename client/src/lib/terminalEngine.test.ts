import { describe, expect, it } from "vitest";
import {
  mysqlAccessDenied,
  navigateHistory,
  parseShellCommand,
  unknownCommandMessage,
} from "./terminalEngine";

describe("parseShellCommand", () => {
  it("空输入", () => {
    expect(parseShellCommand("   ")).toEqual({ type: "empty" });
  });

  it("help / cls / clear（大小写不敏感）", () => {
    expect(parseShellCommand("help")).toEqual({ type: "help" });
    expect(parseShellCommand("HELP")).toEqual({ type: "help" });
    expect(parseShellCommand("cls")).toEqual({ type: "clear" });
    expect(parseShellCommand("clear")).toEqual({ type: "clear" });
  });

  it("解析 mysql -u <用户> -p", () => {
    expect(parseShellCommand("mysql -u root -p")).toEqual({ type: "mysql", username: "root" });
    expect(parseShellCommand("MYSQL -U demo -P")).toEqual({ type: "mysql", username: "demo" });
    expect(parseShellCommand("  mysql   -u   alice   -p  ")).toEqual({ type: "mysql", username: "alice" });
  });

  it("用户名为空时进入密码流程并标记空用户名", () => {
    expect(parseShellCommand("mysql -u -p")).toEqual({ type: "mysql", username: "" });
    expect(parseShellCommand("mysql -u   -p")).toEqual({ type: "mysql", username: "" });
  });

  it("其他命令按未知命令处理", () => {
    expect(parseShellCommand("dir")).toEqual({ type: "unknown", raw: "dir" });
    expect(parseShellCommand("mysql -u root")).toEqual({ type: "unknown", raw: "mysql -u root" });
    expect(parseShellCommand("echo hi")).toEqual({ type: "unknown", raw: "echo hi" });
  });
});

describe("提示文案", () => {
  it("未知命令提示格式", () => {
    expect(unknownCommandMessage("dir")).toBe("'dir' 不是内部或外部命令，也不是可运行的程序");
  });

  it("MySQL 登录失败提示格式", () => {
    expect(mysqlAccessDenied("bob")).toBe(
      "ERROR 1045 (28000): Access denied for user 'bob'@'localhost' (using password: YES)",
    );
    expect(mysqlAccessDenied("")).toBe(
      "ERROR 1045 (28000): Access denied for user ''@'localhost' (using password: YES)",
    );
  });
});

describe("T-455 终端历史导航（键盘与触屏按钮共用）", () => {
  it("up：无历史不变；首次跳到最新；继续上移并在最早的命令处停住", () => {
    expect(navigateHistory([], null, "up")).toEqual({ historyIndex: null, input: null });
    expect(navigateHistory(["help", "cls"], null, "up")).toEqual({ historyIndex: 1, input: "cls" });
    expect(navigateHistory(["help", "cls"], 1, "up")).toEqual({ historyIndex: 0, input: "help" });
    expect(navigateHistory(["help", "cls"], 0, "up")).toEqual({ historyIndex: 0, input: "help" });
  });

  it("down：未在浏览时不变；下移到最新之后清空输入并回到当前输入", () => {
    expect(navigateHistory(["help", "cls"], null, "down")).toEqual({ historyIndex: null, input: null });
    expect(navigateHistory(["help", "cls"], 0, "down")).toEqual({ historyIndex: 1, input: "cls" });
    expect(navigateHistory(["help", "cls"], 1, "down")).toEqual({ historyIndex: null, input: "" });
  });

  it("空字符串历史项也能安全返回空文本而不返回 null", () => {
    expect(navigateHistory([""], null, "up")).toEqual({ historyIndex: 0, input: "" });
  });
});
