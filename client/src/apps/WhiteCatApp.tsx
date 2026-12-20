import { useCallback, useState, type ReactElement } from "react";
import { WhiteCat } from "../agent/WhiteCat";
import { getWhiteCatOpeningLines, getWhiteCatTwistLines, toWhiteCatParagraphs, twistSeenFlagKey } from "../lib/whiteCat";
import { useGameStore } from "../state/gameStore";
import type { AppProps } from "./types";

type ReplayKind = "opening" | "twist" | null;

interface WhiteCatContentProps {
  mode: "idle" | "twist";
}

function Paragraphs({ lines }: { lines: unknown[] }): ReactElement {
  const paragraphs = toWhiteCatParagraphs(lines);
  return (
    <div className="xp-whitecat-text" aria-label="台词">
      {paragraphs.map((paragraph, index) => (
        <p key={index} className="xp-whitecat-paragraph">
          {paragraph.map((line, lineIndex) => (
            <span key={lineIndex} className="xp-whitecat-line">
              {line}
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}

/**
 * 白猫窗口内部（按 mode 重新挂载，避免 idle ↔ twist 切换残留播放状态）。
 * - idle：安静坐姿 + 开场台词文本；【重看】→ WhiteCat mode="replay" 逐句重放开场台词；
 * - twist：WhiteCat mode="twist" 逐句播放反转台词（空字符串作为段落停顿，不显示为句子）；
 *   播放完回调 → 写 twistSeenFlag（立即保存，仅写一次）；随后显示完整台词与【重看】
 *   （replay 不重复写 flag）。
 */
function WhiteCatContent({ mode }: WhiteCatContentProps): ReactElement {
  const content = useGameStore((s) => s.content);
  const setFlag = useGameStore((s) => s.setFlag);
  const whiteCat = content?.whiteCat ?? null;

  const seenFlag = twistSeenFlagKey(whiteCat);
  const [twistCompleted, setTwistCompleted] = useState<boolean>(() => {
    if (mode !== "twist" || !seenFlag) return false;
    const game = useGameStore.getState();
    return game.state?.chapters[game.chapterId]?.flags?.[seenFlag] === true;
  });
  const [replay, setReplay] = useState<ReplayKind>(null);

  const handleTwistFinished = useCallback((): void => {
    setTwistCompleted(true);
    if (!seenFlag) return;
    const game = useGameStore.getState();
    const flags = game.state?.chapters[game.chapterId]?.flags ?? {};
    if (flags[seenFlag] !== true) {
      setFlag(seenFlag, true, { immediate: true });
    }
  }, [seenFlag, setFlag]);

  if (!whiteCat) {
    return <div className="xp-app-empty">程序文件已损坏。</div>;
  }

  const rawOpening = whiteCat.openingLines ?? [];
  const rawTwist = whiteCat.twistLines ?? [];
  const playableOpening = getWhiteCatOpeningLines(whiteCat);
  const playableTwist = getWhiteCatTwistLines(whiteCat);

  // 反转播放中
  if (mode === "twist" && !twistCompleted && replay === null && playableTwist.length > 0) {
    return (
      <div className="xp-whitecat-app">
        <WhiteCat lines={rawTwist} mode="twist" onFinished={handleTwistFinished} />
      </div>
    );
  }

  // 重看模式（不写 flag）
  if (replay === "twist") {
    return (
      <div className="xp-whitecat-app">
        <WhiteCat lines={rawTwist} mode="replay" onFinished={() => setReplay(null)} />
      </div>
    );
  }
  if (replay === "opening") {
    return (
      <div className="xp-whitecat-app">
        <WhiteCat lines={rawOpening} mode="replay" onFinished={() => setReplay(null)} />
      </div>
    );
  }

  const showTwistStatic = mode === "twist";
  return (
    <div className="xp-whitecat-app">
      <WhiteCat lines={[]} mode="idle" />
      <div className="xp-whitecat-panel">
        {showTwistStatic ? <Paragraphs lines={rawTwist} /> : <Paragraphs lines={rawOpening} />}
        <div className="xp-whitecat-actions">
          {showTwistStatic ? (
            <button
              type="button"
              className="xp-btn xp-btn-small"
              onClick={() => setReplay("twist")}
              disabled={playableTwist.length === 0}
            >
              重看
            </button>
          ) : (
            <button
              type="button"
              className="xp-btn xp-btn-small"
              onClick={() => setReplay("opening")}
              disabled={playableOpening.length === 0}
            >
              重看
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** M2（8.3.2）：白猫窗口（小猫.exe / 合并名单后的自动反转）。 */
export function WhiteCatApp({ payload }: AppProps): ReactElement {
  const mode = payload.whiteCatMode === "twist" ? "twist" : "idle";
  return <WhiteCatContent key={mode} mode={mode} />;
}
