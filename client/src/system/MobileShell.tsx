import type { ReactElement } from "react";
import { useMobileShell } from "../hooks/useMobileShell";

/** 手机端全局外壳挂载点：只维护 documentElement class / CSS 变量 / 键盘避让，不渲染任何 DOM。 */
export function MobileShell(): ReactElement | null {
  useMobileShell();
  return null;
}
