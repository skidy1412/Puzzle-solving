import type { ReactElement } from "react";
import type { Hint } from "../api/types";
import { PixelIcon } from "../components/PixelIcon";
import { getHintLevel, withHintLevel } from "../lib/flags";
import { useGameStore } from "../state/gameStore";
import type { AppProps } from "./types";

/** 渐进式提示：按 chapter.json 的 hints 逐级显示，进度存 flags.hintLevels。 */
export function HintPanel(_props: AppProps): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const setFlag = useGameStore((s) => s.setFlag);

  const hints = content?.hints ?? [];

  if (!content || !chapter) {
    return <div className="xp-app-empty">提示内容暂不可用。</div>;
  }

  const showNext = (hint: Hint): void => {
    const current = getHintLevel(chapter.flags, hint.id);
    const next = Math.min(hint.steps.length, current + 1);
    if (next === current) return;
    setFlag("hintLevels", withHintLevel(chapter.flags, hint.id, next), { immediate: true });
  };

  return (
    <div className="xp-hints">
      <div className="xp-hints-intro">
        <PixelIcon name="hints" size={20} />
        <span>遇到卡关时可以看看这里。提示会一条一条给出，不会直接告诉你答案。</span>
      </div>
      <div className="xp-hints-list">
        {hints.length === 0 && <div className="xp-app-empty">本章暂无提示。</div>}
        {hints.map((hint) => {
          const total = hint.steps.length;
          const level = Math.min(total, getHintLevel(chapter.flags, hint.id));
          const done = level >= total;
          return (
            <section key={hint.id} className="xp-hint-card xp-raised">
              <div className="xp-hint-card-head">
                <h3 className="xp-hint-title">{hint.title}</h3>
                <span className="xp-hint-progress">
                  已显示 {level} / {total} 条
                </span>
              </div>
              {level === 0 && <div className="xp-hint-empty">还没有显示任何提示。</div>}
              <ol className="xp-hint-steps">
                {hint.steps.slice(0, level).map((step, index) => (
                  <li key={index} className="xp-hint-step">
                    <span className="xp-hint-step-num">提示 {index + 1}</span>
                    <span className="xp-hint-step-text">{step}</span>
                  </li>
                ))}
              </ol>
              <div className="xp-hint-actions">
                <button
                  type="button"
                  className="xp-btn"
                  onClick={() => showNext(hint)}
                  disabled={done}
                >
                  {done ? "已全部显示" : "显示下一条"}
                </button>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
