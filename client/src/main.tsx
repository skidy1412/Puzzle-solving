// [SOURCE_CLUE_SLOT:chapter-01] 源码线索占位：hello world
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/shell.css";
import "./styles/desktop.css";
import "./styles/apps.css";
import "./styles/hacker.css";
import "./styles/chapter2.css";
import "./styles/chapter3.css";
import "./styles/settlement.css";

const container = document.getElementById("root");
if (!container) {
  throw new Error("未找到 #root 挂载节点");
}

createRoot(container).render(<App />);
