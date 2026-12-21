// [SOURCE_CLUE_SLOT:chapter-01] 源码线索占位：hello world
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { applyMobileShellFromEnvironment } from "./lib/mobile";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/shell.css";
import "./styles/desktop.css";
import "./styles/apps.css";
import "./styles/hacker.css";
import "./styles/chapter2.css";
import "./styles/chapter3.css";
import "./styles/settlement.css";
import "./styles/account.css";

// 首帧前同步手机端外壳 class / --xp-vw / --xp-vh，避免横屏布局闪动（桌面端不写任何内容）。
applyMobileShellFromEnvironment();

const container = document.getElementById("root");
if (!container) {
  throw new Error("未找到 #root 挂载节点");
}

createRoot(container).render(<App />);
