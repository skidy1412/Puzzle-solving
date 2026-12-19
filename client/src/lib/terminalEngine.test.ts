import { describe, expect, it } from "vitest";
import {
  mysqlAccessDenied,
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
