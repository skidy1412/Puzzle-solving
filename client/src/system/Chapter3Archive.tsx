import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import type { EndingArchiveConfig } from "../api/types";
import {
  DEFAULT_ARCHIVE_FLAG,
  classifyArchiveLine,
  resolveArchiveName,
  splitArchiveLineValue,
} from "../lib/chapter3Ending";
import { useGameStore } from "../state/gameStore";

const POWER_OFF_MS = 1000;

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * 档案屏（2004 年归档页，2003 侧最后一屏）：
 * - 扫描件质感纸页，显示 caseNo 与 lines；
 * - “送交人”一栏可填写：仅接受 options 中非空 label（如“周工”）或留空（anonymous），否则提示 invalidText；
 * - 姓名/备注涂黑处悬停分别显示 nameHover（手写体）/ remarkHover（钢笔字），不可修改；
 * - 确认后播放约 1s 断电收黑 → 写 flags[archive.flag]（immediate）→ 进入 2026 结局层。
 */
export function ArchiveScreen({ archive }: { archive?: EndingArchiveConfig }): ReactElement {
  const setFlag = useGameStore((s) => s.setFlag);
  const mountedRef = useRef(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [nameInput, setNameInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [poweringOff, setPoweringOff] = useState(false);

  const archiveFlag = trimmed(archive?.flag) || DEFAULT_ARCHIVE_FLAG;
  const lines = Array.isArray(archive?.lines) ? archive.lines.filter((line): line is string => typeof line === "string") : [];
  const options = Array.isArray(archive?.options) ? archive.options.filter((option) => Boolean(option && typeof option.id === "string")) : [];
  const caseNo = trimmed(archive?.caseNo);
  const placeholder = typeof archive?.placeholder === "string" ? archive.placeholder : "（空）";
  const nameHover = trimmed(archive?.nameHover);
  const remarkHover = trimmed(archive?.remarkHover);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (poweringOff) return;
    const resolved = resolveArchiveName(nameInput, archive);
    if (!resolved.ok) {
      setError(resolved.error);
      return;
    }
    setError(null);
    setPoweringOff(true);
    // 断电式收黑约 1s，随后写 archiveNamed（immediate）→ 父层切换到 2026 结局层。
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (!mountedRef.current) return;
      setFlag(archiveFlag, resolved.id, { immediate: true });
    }, POWER_OFF_MS);
  };

  return (
    <div
      className={`xp-finale-overlay xp-finale-archive ${poweringOff ? "is-poweroff" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="归档页"
    >
      <div className="xp-archive-paper">
        {caseNo && (
          <div className="xp-archive-caseno" aria-label={`案件编号 ${caseNo}`}>
            {caseNo}
          </div>
        )}
        <form className="xp-archive-form" onSubmit={handleSubmit}>
          {lines.map((line, index) => {
            const kind = classifyArchiveLine(line);
            const { label, value } = splitArchiveLineValue(line);
            if (kind === "submitter") {
              return (
                <div key={index} className="xp-archive-row is-submitter">
                  <label className="xp-archive-label" htmlFor="xp-archive-submitter-input">
                    {label || "送 交 人："}
                  </label>
                  <input
                    id="xp-archive-submitter-input"
                    className="xp-archive-input"
                    type="text"
                    value={nameInput}
                    onChange={(event) => {
                      setNameInput(event.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={placeholder}
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    disabled={poweringOff}
                    aria-label="送交人"
                  />
                </div>
              );
            }
            if (kind === "name" || kind === "remark") {
              const hoverText = kind === "name" ? nameHover : remarkHover;
              return (
                <div key={index} className={`xp-archive-row is-redacted is-${kind}`}>
                  <span className="xp-archive-label">{label}</span>
                  <span
                    className={`xp-archive-redact ${kind === "name" ? "is-handwritten" : "is-pen"}`}
                    tabIndex={0}
                    aria-label={`${label}${value}${hoverText ? `（${hoverText}）` : ""}`}
                  >
                    <span className="xp-archive-redact-value" aria-hidden="true">
                      {value || "　　"}
                    </span>
                    {hoverText && (
                      <span className={`xp-archive-hover is-${kind}`} role="tooltip">
                        {hoverText}
                      </span>
                    )}
                  </span>
                </div>
              );
            }
            return (
              <div key={index} className="xp-archive-row">
                <span className="xp-archive-line">{line}</span>
              </div>
            );
          })}
          {options.length > 0 && (
            <div className="xp-archive-quick" role="group" aria-label="送交人选项">
              {options.map((option) => {
                const label = trimmed(option.label);
                return (
                  <button
                    key={option.id}
                    type="button"
                    className="xp-archive-quickbtn"
                    disabled={poweringOff}
                    onClick={() => {
                      setNameInput(label);
                      if (error) setError(null);
                    }}
                  >
                    {label || "留空"}
                  </button>
                );
              })}
            </div>
          )}
          <div className="xp-archive-actions">
            <button type="submit" className="xp-btn xp-btn-primary" disabled={poweringOff}>
              封存
            </button>
          </div>
          {error && (
            <div className="xp-archive-error" role="alert">
              {error}
            </div>
          )}
        </form>
      </div>
      {poweringOff && <div className="xp-archive-poweroff" aria-hidden="true" />}
    </div>
  );
}
