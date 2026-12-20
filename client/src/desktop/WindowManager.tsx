import type { ReactElement } from "react";
import { Browser } from "../apps/Browser";
import { FileExplorer } from "../apps/FileExplorer";
import { ImageViewer } from "../apps/ImageViewer";
import { MailClient } from "../apps/MailClient";
import { Notepad } from "../apps/Notepad";
import { ProgramWindow } from "../apps/ProgramWindow";
import { Terminal } from "../apps/Terminal";
import { TextViewer } from "../apps/TextViewer";
import { WhiteCatApp } from "../apps/WhiteCatApp";
import { WorksheetApp } from "../apps/WorksheetApp";
import type { AppProps } from "../apps/types";
import { useUiStore, type WindowState } from "../state/uiStore";
import { WindowFrame } from "./WindowFrame";

function renderApp(win: WindowState, active: boolean): ReactElement {
  const props: AppProps = { windowId: win.id, active, payload: win.payload };
  switch (win.app) {
    case "explorer":
      return <FileExplorer {...props} />;
    case "text":
      return <TextViewer {...props} />;
    case "image":
      return <ImageViewer {...props} />;
    case "terminal":
      return <Terminal {...props} />;
    case "mail":
      return <MailClient {...props} />;
    case "browser":
      return <Browser {...props} />;
    case "notepad":
      return <Notepad {...props} />;
    case "worksheet":
      return <WorksheetApp {...props} />;
    case "white-cat":
      return <WhiteCatApp {...props} />;
    case "program":
      return <ProgramWindow {...props} />;
    default:
      return <div className="xp-app-empty">未知应用</div>;
  }
}

/** 窗口层：多窗口并存、焦点切换；最小化窗口保持挂载以保留应用内状态。 */
export function WindowManager(): ReactElement {
  const windows = useUiStore((s) => s.windows);
  const activeWindowId = useUiStore((s) => s.activeWindowId);

  return (
    <div className="xp-window-layer">
      {windows.map((win) => {
        const active = win.id === activeWindowId;
        return (
          <WindowFrame key={win.id} win={win} active={active}>
            {renderApp(win, active)}
          </WindowFrame>
        );
      })}
    </div>
  );
}
