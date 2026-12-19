import type { ReactElement } from "react";
import { useGameStore } from "../state/gameStore";
import type { AppProps } from "./types";

/** 玩家记事本：内容防抖保存到 state.chapters[chapterId].notes，不参与任何校验。 */
export function Notepad(_props: AppProps): ReactElement {
  const notes = useGameStore((s) => s.state?.chapters[s.chapterId]?.notes ?? "");
  const setNotes = useGameStore((s) => s.setNotes);

  return (
    <div className="xp-notepad">
      <textarea
        className="xp-notepad-text xp-sunken"
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
        placeholder="在这里记下你的推理与线索……"
        spellCheck={false}
        aria-label="记事本内容"
      />
      <div className="xp-notepad-status">
        <span>内容会自动保存到本机存档</span>
        <span>{notes.length} 字</span>
      </div>
    </div>
  );
}
