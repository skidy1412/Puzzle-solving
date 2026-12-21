import { describe, expect, it } from "vitest";
import {
  BOOT_HINT_CONTINUE,
  BOOT_HINT_LAST_DESKTOP,
  BOOT_HINT_LAST_LOGIN,
  BOOT_HINT_TOUCH_CONTINUE,
  BOOT_HINT_TOUCH_LAST_DESKTOP,
  BOOT_HINT_TOUCH_LAST_LOGIN,
  DEFAULT_BOOT_DELAY_MS,
  advanceBootProgress,
  createBootProgress,
  getBootHint,
  isBootAdvanceKey,
  isBootAdvancePointer,
  resolveBootLineDelayMs,
  revealBootLine,
} from "./boot";

function startedBoot(total: number) {
  return revealBootLine(createBootProgress(total));
}

describe("开机画面首行延迟解析", () => {
  it("合法 delayMs 原样使用，负值归零，非法/缺省回退 300", () => {
    expect(resolveBootLineDelayMs({ delayMs: 400 })).toBe(400);
    expect(resolveBootLineDelayMs({ delayMs: 0 })).toBe(0);
    expect(resolveBootLineDelayMs({ delayMs: -50 })).toBe(0);
    expect(resolveBootLineDelayMs({ delayMs: Number.NaN })).toBe(DEFAULT_BOOT_DELAY_MS);
    expect(resolveBootLineDelayMs({ delayMs: Number.POSITIVE_INFINITY })).toBe(DEFAULT_BOOT_DELAY_MS);
    expect(resolveBootLineDelayMs({})).toBe(DEFAULT_BOOT_DELAY_MS);
    expect(resolveBootLineDelayMs(null)).toBe(DEFAULT_BOOT_DELAY_MS);
    expect(resolveBootLineDelayMs(undefined)).toBe(DEFAULT_BOOT_DELAY_MS);
  });
});

describe("开机画面逐行推进状态机", () => {
  it("初始不显示任何行，空 lines 直接完成", () => {
    const progress = createBootProgress(6);
    expect(progress).toEqual({ total: 6, shown: 0, completed: false });
    expect(getBootHint(progress)).toBeNull();
    expect(createBootProgress(0)).toEqual({ total: 0, shown: 0, completed: true });
    expect(createBootProgress(-3).completed).toBe(true);
  });

  it("首行出现后停住：只显示一行，不按 Enter 永不推进", () => {
    let progress = startedBoot(3);
    expect(progress.shown).toBe(1);
    expect(progress.completed).toBe(false);
    expect(getBootHint(progress)).toBe(BOOT_HINT_CONTINUE);
    // 重复调用 reveal 不会继续显示
    progress = revealBootLine(progress);
    expect(progress.shown).toBe(1);
  });

  it("每按一次 Enter 只推进一行，最后一行按 Enter 才完成", () => {
    let progress = startedBoot(3);
    progress = advanceBootProgress(progress);
    expect(progress).toEqual({ total: 3, shown: 2, completed: false });
    expect(getBootHint(progress)).toBe(BOOT_HINT_CONTINUE);

    progress = advanceBootProgress(progress);
    expect(progress).toEqual({ total: 3, shown: 3, completed: false });
    expect(getBootHint(progress)).toBe(BOOT_HINT_LAST_LOGIN);

    progress = advanceBootProgress(progress);
    expect(progress).toEqual({ total: 3, shown: 3, completed: true });
    expect(getBootHint(progress)).toBeNull();

    // 完成后再按 Enter 保持不变
    expect(advanceBootProgress(progress)).toBe(progress);
  });

  it("重新启动重播（新状态）同样按 Enter 逐行推进，可正常完成", () => {
    expect(advanceBootProgress(startedBoot(1))).toEqual({ total: 1, shown: 1, completed: true });
    expect(advanceBootProgress(startedBoot(2))).toEqual({ total: 2, shown: 2, completed: false });
  });

  it("首行尚未出现时按 Enter 不推进；单行内容无中间行", () => {
    const initial = createBootProgress(2);
    expect(advanceBootProgress(initial)).toBe(initial);
    expect(revealBootLine(initial)).toEqual({ total: 2, shown: 1, completed: false });
  });

  it("最后一行提示可按返回目标区分", () => {
    const last = { total: 1, shown: 1, completed: false };
    expect(getBootHint(last)).toBe(BOOT_HINT_LAST_LOGIN);
    expect(getBootHint(last, BOOT_HINT_LAST_DESKTOP)).toBe(BOOT_HINT_LAST_DESKTOP);
  });
});

describe("开机画面按键判定", () => {
  it("仅普通 Enter 生效", () => {
    expect(isBootAdvanceKey({ key: "Enter" })).toBe(true);
  });

  it("非 Enter 键（空格、字符、方向键、Esc 等）一律不生效", () => {
    for (const key of [" ", "Spacebar", "a", "ArrowDown", "Escape", "Tab", "NumpadEnter"]) {
      expect(isBootAdvanceKey({ key })).toBe(false);
    }
  });

  it("忽略按住重复、输入法组合与带修饰键的 Enter", () => {
    expect(isBootAdvanceKey({ key: "Enter", repeat: true })).toBe(false);
    expect(isBootAdvanceKey({ key: "Enter", isComposing: true })).toBe(false);
    expect(isBootAdvanceKey({ key: "Enter", keyCode: 229 })).toBe(false);
    expect(isBootAdvanceKey({ key: "Enter", ctrlKey: true })).toBe(false);
    expect(isBootAdvanceKey({ key: "Enter", metaKey: true })).toBe(false);
    expect(isBootAdvanceKey({ key: "Enter", altKey: true })).toBe(false);
    expect(isBootAdvanceKey({ key: "Enter", repeat: false, isComposing: false, keyCode: 13 })).toBe(true);
  });
});

describe("T-455 触屏开机画面（§22）", () => {
  it("触屏提示文案：中间行“点击屏幕继续…”，末行按返回目标区分", () => {
    let progress = startedBoot(2);
    expect(getBootHint(progress, BOOT_HINT_LAST_LOGIN, BOOT_HINT_TOUCH_LAST_LOGIN)).toBe(BOOT_HINT_TOUCH_CONTINUE);
    progress = advanceBootProgress(progress);
    expect(getBootHint(progress, BOOT_HINT_LAST_LOGIN, BOOT_HINT_TOUCH_LAST_LOGIN)).toBe(
      BOOT_HINT_TOUCH_LAST_LOGIN,
    );
    expect(getBootHint(progress, BOOT_HINT_LAST_DESKTOP, BOOT_HINT_TOUCH_LAST_DESKTOP)).toBe(
      BOOT_HINT_TOUCH_LAST_DESKTOP,
    );
    // 未显示首行或已完成时仍不提示
    expect(getBootHint(createBootProgress(2), BOOT_HINT_LAST_LOGIN, BOOT_HINT_TOUCH_LAST_LOGIN)).toBeNull();
    expect(getBootHint({ total: 2, shown: 2, completed: true }, BOOT_HINT_LAST_LOGIN, BOOT_HINT_TOUCH_LAST_LOGIN)).toBeNull();
  });

  it("不传触屏文案时保持原桌面提示不变", () => {
    const progress = startedBoot(2);
    expect(getBootHint(progress)).toBe(BOOT_HINT_CONTINUE);
    expect(getBootHint(progress, BOOT_HINT_LAST_DESKTOP)).toBe(BOOT_HINT_CONTINUE);
    expect(getBootHint(advanceBootProgress(progress), BOOT_HINT_LAST_DESKTOP)).toBe(BOOT_HINT_LAST_DESKTOP);
  });

  it("触屏点击判定：只接受主触点 touch / pen，鼠标点击仍被忽略", () => {
    expect(isBootAdvancePointer({ pointerType: "touch", isPrimary: true, button: 0 })).toBe(true);
    expect(isBootAdvancePointer({ pointerType: "pen", isPrimary: true, button: 0 })).toBe(true);
    expect(isBootAdvancePointer({ pointerType: "touch" })).toBe(true);
    expect(isBootAdvancePointer({ pointerType: "touch", isPrimary: false })).toBe(false);
    expect(isBootAdvancePointer({ pointerType: "touch", button: 2 })).toBe(false);
    expect(isBootAdvancePointer({ pointerType: "mouse", isPrimary: true, button: 0 })).toBe(false);
    expect(isBootAdvancePointer({ pointerType: "", button: 0 })).toBe(false);
    expect(isBootAdvancePointer({})).toBe(false);
  });

  it("触屏点击同样只能逐行推进（一次点击只前进一步，不可一键跳过）", () => {
    let progress = startedBoot(3);
    progress = advanceBootProgress(progress);
    expect(progress.shown).toBe(2);
    expect(progress.completed).toBe(false);
    progress = advanceBootProgress(progress);
    expect(progress.shown).toBe(3);
    expect(progress.completed).toBe(false);
    progress = advanceBootProgress(progress);
    expect(progress.completed).toBe(true);
  });
});
