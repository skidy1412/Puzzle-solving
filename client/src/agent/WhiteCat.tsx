import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";
import {
  WHITE_CAT_TICK_MS,
  advancePlaybackByClick,
  isWhiteCatStanding,
  normalizeWhiteCatLines,
  startPlayback,
  tickPlayback,
  visibleWhiteCatLines,
  type WhiteCatMode,
  type WhiteCatPlaybackState,
} from "./whiteCatPlayback";
import "./WhiteCat.css";

/**
 * 白猫（`小猫.exe` 窗口 & 合并名单瞬间的反转台词）。
 * - 纯 SVG/CSS 绘制（白毛、浅蓝眼睛、尾巴摆动/眨眼动画），不引入外部图片或网络资源；
 * - props 契约（ARCHITECTURE 8.3.11）：
 *   { lines, mode: "idle" | "twist" | "replay", onFinished?, className? }
 *   - idle：安静坐姿（微动画），不显示台词；
 *   - twist：站起 + 逐字显示 lines（定时自动打字；点击或回车/空格推进），播放完回调 onFinished；
 *   - replay：坐姿逐句重放 lines（同样支持自动/点击推进），播放完照常回调 onFinished。
 *     （是否写 twistSeen 由前端决定：建议仅在 mode === "twist" 时写。）
 * - 不出现元叙事名称，不含任何谜题答案。
 */

export type { WhiteCatMode } from "./whiteCatPlayback";

export interface WhiteCatProps {
  lines: string[];
  mode: WhiteCatMode;
  onFinished?: () => void;
  className?: string;
}

interface PlaybackSlot {
  key: string;
  state: WhiteCatPlaybackState;
}

const OUTLINE = "#3a3f5c";

function WhiteCatArt({ standing, uid }: { standing: boolean; uid: string }): ReactElement {
  const furFill = `url(#${uid}-fur)`;
  const eyeFill = `url(#${uid}-eye)`;
  const stroke = {
    stroke: OUTLINE,
    strokeWidth: 3.2,
    strokeLinejoin: "round" as const,
    strokeLinecap: "round" as const,
  };
  return (
    <svg
      className="xp-white-cat-svg"
      viewBox="0 0 160 160"
      role="presentation"
      focusable="false"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${uid}-fur`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="62%" stopColor="#f8f9ff" />
          <stop offset="100%" stopColor="#e4eaf7" />
        </linearGradient>
        <radialGradient id={`${uid}-eye`} cx="50%" cy="36%" r="68%">
          <stop offset="0%" stopColor="#f0fbff" />
          <stop offset="55%" stopColor="#a6dcfb" />
          <stop offset="100%" stopColor="#5da8e6" />
        </radialGradient>
        <radialGradient id={`${uid}-eye-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#c6ecff" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#c6ecff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-cheek`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffc6d6" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#ffc6d6" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse
        className="xp-white-cat-shadow"
        cx="80"
        cy={standing ? 149 : 147}
        rx={standing ? 34 : 42}
        ry="7"
        fill="rgba(32,44,86,0.16)"
      />

      {standing ? (
        <g className="xp-white-cat-pose is-standing">
          <g className="xp-white-cat-tail">
            <path
              d="M108 130 C136 132 152 112 148 82 C146 68 135 67 133 79 C134 100 130 116 106 120 Z"
              fill={furFill}
              {...stroke}
            />
          </g>
          <g className="xp-white-cat-body">
            <path
              d="M58 145 C54 118 60 84 80 78 C100 84 106 118 102 145 C100 151 60 151 58 145 Z"
              fill={furFill}
              {...stroke}
            />
            <path
              d="M68 108 C66 120 68 136 80 138 C92 136 94 120 92 108 C88 102 72 102 68 108 Z"
              fill="#ffffff"
              opacity="0.8"
            />
            <ellipse cx="66" cy="146" rx="11" ry="6.5" fill="#ffffff" {...stroke} strokeWidth={2.8} />
            <ellipse cx="94" cy="146" rx="11" ry="6.5" fill="#ffffff" {...stroke} strokeWidth={2.8} />
            <ellipse
              cx="68"
              cy="106"
              rx="8"
              ry="10.5"
              transform="rotate(-14 68 106)"
              fill="#ffffff"
              {...stroke}
              strokeWidth={2.8}
            />
            <ellipse
              cx="92"
              cy="106"
              rx="8"
              ry="10.5"
              transform="rotate(14 92 106)"
              fill="#ffffff"
              {...stroke}
              strokeWidth={2.8}
            />
          </g>
          <g className="xp-white-cat-head">
            <path d="M48 36 L43 8 C42 1 50 -1 56 3 L75 20 Z" fill={furFill} {...stroke} />
            <path d="M112 36 L117 8 C118 1 110 -1 104 3 L85 20 Z" fill={furFill} {...stroke} />
            <path d="M51 30 L49 13 L64 22 Z" fill="#f6bfd0" />
            <path d="M109 30 L111 13 L96 22 Z" fill="#f6bfd0" />
            <path
              d="M80 18 C104 18 121 34 121 58 C121 82 103 96 80 96 C57 96 39 82 39 58 C39 34 56 18 80 18 Z"
              fill={furFill}
              {...stroke}
            />
            <path
              d="M72 28 C74 24 78 23 80 26 C82 23 86 24 88 28"
              fill="none"
              stroke="#c9d1ea"
              strokeWidth={2.4}
              strokeLinecap="round"
            />
            <ellipse cx="64" cy="58" rx="14" ry="15" fill={`url(#${uid}-eye-glow)`} className="xp-white-cat-eye-glow" />
            <ellipse cx="96" cy="58" rx="14" ry="15" fill={`url(#${uid}-eye-glow)`} className="xp-white-cat-eye-glow" />
            <g className="xp-white-cat-eyes">
              <ellipse cx="64" cy="58" rx="8.8" ry="10.4" fill={eyeFill} stroke={OUTLINE} strokeWidth={2.6} />
              <ellipse cx="96" cy="58" rx="8.8" ry="10.4" fill={eyeFill} stroke={OUTLINE} strokeWidth={2.6} />
              <ellipse cx="64" cy="59" rx="3.5" ry="6.2" fill="#263253" />
              <ellipse cx="96" cy="59" rx="3.5" ry="6.2" fill="#263253" />
              <circle cx="61.3" cy="54.2" r="2.7" fill="#ffffff" />
              <circle cx="93.3" cy="54.2" r="2.7" fill="#ffffff" />
              <circle cx="66.4" cy="62" r="1.3" fill="#ffffff" opacity="0.9" />
              <circle cx="98.4" cy="62" r="1.3" fill="#ffffff" opacity="0.9" />
            </g>
            <path
              d="M55 44 L71 40 M105 44 L89 40"
              stroke="#8d97bf"
              strokeWidth={2.2}
              strokeLinecap="round"
            />
            <ellipse cx="54" cy="76" rx="9" ry="5" fill={`url(#${uid}-cheek)`} />
            <ellipse cx="106" cy="76" rx="9" ry="5" fill={`url(#${uid}-cheek)`} />
            <path d="M77 68 L83 68 L80 72 Z" fill="#f28fa8" stroke={OUTLINE} strokeWidth={1.3} strokeLinejoin="round" />
            <path
              d="M80 72 Q76 77 72 74 M80 72 Q84 77 88 74"
              fill="none"
              stroke={OUTLINE}
              strokeWidth={1.8}
              strokeLinecap="round"
            />
            <path
              d="M42 65 L26 61 M42 71 L26 72 M118 65 L134 61 M118 71 L134 72"
              stroke="#97a0c4"
              strokeWidth={1.6}
              strokeLinecap="round"
            />
          </g>
          <g className="xp-white-cat-collar">
            <path d="M62 89 Q80 100 98 89" fill="none" stroke="#7fa8e8" strokeWidth={5} strokeLinecap="round" />
            <circle cx="80" cy="97" r="4.6" fill="#ffe08a" stroke={OUTLINE} strokeWidth={1.8} />
            <circle cx="78.6" cy="95.4" r="1.3" fill="#ffffff" />
          </g>
          <g
            className="xp-white-cat-sparks"
            stroke="#9fd8fb"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          >
            <path className="xp-white-cat-spark" d="M20 34 L26 28 L24 36 L31 33" />
            <path className="xp-white-cat-spark" d="M132 22 L138 16 L136 24 L143 21" />
            <path className="xp-white-cat-spark" d="M140 128 L146 124 L144 131 L150 130" />
          </g>
        </g>
      ) : (
        <g className="xp-white-cat-pose is-sitting">
          <g className="xp-white-cat-tail">
            <path
              d="M112 133 C138 136 148 112 136 96 C131 89 121 92 124 101 C130 116 128 124 110 124 Z"
              fill={furFill}
              {...stroke}
            />
          </g>
          <g className="xp-white-cat-body">
            <path
              d="M52 141 C48 115 58 94 80 94 C102 94 112 115 108 141 C106 148 54 148 52 141 Z"
              fill={furFill}
              {...stroke}
            />
            <path
              d="M66 122 C70 116 90 116 94 122 C96 134 88 143 80 143 C72 143 64 134 66 122 Z"
              fill="#ffffff"
              opacity="0.8"
            />
            <ellipse cx="66" cy="140" rx="11" ry="7" fill="#ffffff" {...stroke} strokeWidth={2.8} />
            <ellipse cx="94" cy="140" rx="11" ry="7" fill="#ffffff" {...stroke} strokeWidth={2.8} />
            <path
              d="M62 138 L62 143 M70 138 L70 143 M90 138 L90 143 M98 138 L98 143"
              stroke={OUTLINE}
              strokeWidth={1.6}
              strokeLinecap="round"
            />
          </g>
          <g className="xp-white-cat-head">
            <path d="M47 55 L42 23 C41 16 48 13 54 17 L74 33 Z" fill={furFill} {...stroke} />
            <path d="M113 55 L118 23 C119 16 112 13 106 17 L86 33 Z" fill={furFill} {...stroke} />
            <path d="M50 47 L48 28 L64 37 Z" fill="#f6bfd0" />
            <path d="M110 47 L112 28 L96 37 Z" fill="#f6bfd0" />
            <path
              d="M80 34 C105 34 122 51 122 76 C122 100 104 113 80 113 C56 113 38 100 38 76 C38 51 55 34 80 34 Z"
              fill={furFill}
              {...stroke}
            />
            <path
              d="M72 44 C74 40 78 39 80 42 C82 39 86 40 88 44"
              fill="none"
              stroke="#c9d1ea"
              strokeWidth={2.4}
              strokeLinecap="round"
            />
            <ellipse cx="55" cy="93" rx="9" ry="5" fill={`url(#${uid}-cheek)`} />
            <ellipse cx="105" cy="93" rx="9" ry="5" fill={`url(#${uid}-cheek)`} />
            <g className="xp-white-cat-eyes">
              <ellipse cx="64" cy="77" rx="8.4" ry="10" fill={eyeFill} stroke={OUTLINE} strokeWidth={2.6} />
              <ellipse cx="96" cy="77" rx="8.4" ry="10" fill={eyeFill} stroke={OUTLINE} strokeWidth={2.6} />
              <ellipse cx="64" cy="78" rx="3.4" ry="5.8" fill="#263253" />
              <ellipse cx="96" cy="78" rx="3.4" ry="5.8" fill="#263253" />
              <circle cx="61.4" cy="73.4" r="2.5" fill="#ffffff" />
              <circle cx="93.4" cy="73.4" r="2.5" fill="#ffffff" />
              <circle cx="66.4" cy="81" r="1.2" fill="#ffffff" opacity="0.9" />
              <circle cx="98.4" cy="81" r="1.2" fill="#ffffff" opacity="0.9" />
            </g>
            <path d="M77 88 L83 88 L80 92 Z" fill="#f28fa8" stroke={OUTLINE} strokeWidth={1.3} strokeLinejoin="round" />
            <path
              d="M80 92 Q76 97 72 94 M80 92 Q84 97 88 94"
              fill="none"
              stroke={OUTLINE}
              strokeWidth={1.8}
              strokeLinecap="round"
            />
            <path
              d="M42 84 L26 80 M42 90 L26 91 M118 84 L134 80 M118 90 L134 91"
              stroke="#97a0c4"
              strokeWidth={1.6}
              strokeLinecap="round"
            />
          </g>
          <g className="xp-white-cat-collar">
            <path d="M62 110 Q80 122 98 110" fill="none" stroke="#7fa8e8" strokeWidth={5} strokeLinecap="round" />
            <circle cx="80" cy="119" r="4.6" fill="#ffe08a" stroke={OUTLINE} strokeWidth={1.8} />
            <circle cx="78.6" cy="117.4" r="1.3" fill="#ffffff" />
          </g>
        </g>
      )}
    </svg>
  );
}

export function WhiteCat({ lines, mode, onFinished, className }: WhiteCatProps): ReactElement {
  const rawKey = Array.isArray(lines) ? lines.join("\u0001") : "";
  const scriptKey = `${mode}\u0000${rawKey}`;
  const cleanLines = useMemo(
    () => normalizeWhiteCatLines(Array.isArray(lines) ? lines : []),
    // 仅当 lines 内容变化时重新规范化（父组件每次渲染传入新数组时不重置播放）
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rawKey],
  );

  const uid = `wp${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  const initialPlayback = (): WhiteCatPlaybackState =>
    startPlayback(mode === "idle" ? [] : cleanLines);

  const [slot, setSlot] = useState<PlaybackSlot>(() => ({ key: scriptKey, state: initialPlayback() }));
  // 上一轮渲染的 slot.key 与当前 scriptKey 不一致（mode/lines 变化）：同步重置播放状态
  if (slot.key !== scriptKey) {
    setSlot({ key: scriptKey, state: initialPlayback() });
  }
  const playback = slot.key === scriptKey ? slot.state : initialPlayback();

  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const finishedKeyRef = useRef<string | null>(null);

  // 自动逐字推进
  useEffect(() => {
    if (mode === "idle") return;
    if (slot.key !== scriptKey) return;
    if (slot.state.done) return;
    const timer = setInterval(() => {
      setSlot((prev) => {
        if (prev.key !== scriptKey || prev.state.done) return prev;
        return { key: scriptKey, state: tickPlayback(prev.state, cleanLines, WHITE_CAT_TICK_MS) };
      });
    }, WHITE_CAT_TICK_MS);
    return () => clearInterval(timer);
  }, [mode, scriptKey, slot.key, slot.state.done, cleanLines]);

  // 播放完成：twist / replay 都会回调一次（是否写 twistSeen 由前端按 mode 决定）
  useEffect(() => {
    if (mode === "idle") {
      finishedKeyRef.current = null;
      return;
    }
    if (slot.key !== scriptKey) return;
    if (!slot.state.done) return;
    if (finishedKeyRef.current === scriptKey) return;
    finishedKeyRef.current = scriptKey;
    onFinishedRef.current?.();
  }, [mode, scriptKey, slot]);

  const interactive = mode !== "idle";
  const handleAdvance = useCallback((): void => {
    if (!interactive) return;
    setSlot((prev) => {
      if (prev.key !== scriptKey || prev.state.done) return prev;
      return { key: scriptKey, state: advancePlaybackByClick(prev.state, cleanLines) };
    });
  }, [interactive, scriptKey, cleanLines]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!interactive) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handleAdvance();
    }
  };

  const visible = visibleWhiteCatLines(playback, cleanLines);
  const standing = isWhiteCatStanding(mode);
  const classes = ["xp-white-cat", `is-${mode}`, standing ? "is-standing" : "is-sitting"];
  if (className) classes.push(className);

  return (
    <div
      className={classes.join(" ")}
      data-mode={mode}
      data-finished={playback.done ? "true" : "false"}
      role={interactive ? "button" : "img"}
      tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? "白猫，点击或按回车继续" : "白猫"}
      onClick={handleAdvance}
      onKeyDown={handleKeyDown}
    >
      <div className="xp-white-cat-stage">
        <WhiteCatArt standing={standing} uid={uid} />
      </div>
      {interactive && (
        <div className="xp-white-cat-lines" aria-live="polite">
          {visible.completed.map((line, index) => (
            <p key={`done-${index}`} className="xp-white-cat-line is-done">
              {line}
            </p>
          ))}
          <p className="xp-white-cat-line is-current">
            <span>{visible.current}</span>
            {!playback.done && <span className="xp-white-cat-caret" aria-hidden="true" />}
          </p>
        </div>
      )}
    </div>
  );
}

export default WhiteCat;
