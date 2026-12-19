import type { WindowPayload } from "../state/uiStore";

/** 所有应用窗口组件共用的属性。 */
export interface AppProps {
  windowId: string;
  active: boolean;
  payload: WindowPayload;
}
