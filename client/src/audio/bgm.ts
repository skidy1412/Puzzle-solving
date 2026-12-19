import { bgmConfig } from "../config/audio";

/**
 * 背景音乐单例（SET-01）。
 * - 槽位文件不存在（__BGM_AVAILABLE__ 为 false）时不创建/不请求音频；
 * - 首次用户交互后尝试播放一次；失败静默处理并标记不可用，不报错、不重试；
 * - 跨界面/账户切换不重启音频；音量与静音由 state.settings 同步。
 */

export interface AudioSettings {
  volume: number;
  muted: boolean;
}

let audio: HTMLAudioElement | null = null;
let listenersBound = false;
let failed = false;
let started = false;
let getSettingsRef: (() => AudioSettings) | null = null;

function isBgmAvailable(): boolean {
  return typeof __BGM_AVAILABLE__ !== "undefined" && __BGM_AVAILABLE__ === true;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return bgmConfig.defaultVolume;
  return Math.min(1, Math.max(0, value));
}

function applySettings(element: HTMLAudioElement, settings: AudioSettings): void {
  element.volume = clamp01(settings.volume);
  element.muted = settings.muted === true;
}

function createAudio(): HTMLAudioElement | null {
  if (failed) return null;
  if (audio) return audio;
  try {
    const element = new Audio();
    element.src = bgmConfig.src;
    element.loop = bgmConfig.loop;
    element.preload = "auto";
    element.addEventListener("error", () => {
      failed = true;
      try {
        element.pause();
      } catch {
        // 静默处理
      }
    });
    audio = element;
    return element;
  } catch {
    failed = true;
    return null;
  }
}

async function tryStart(): Promise<void> {
  if (started || failed) return;
  const settings = getSettingsRef ? getSettingsRef() : { volume: bgmConfig.defaultVolume, muted: false };
  const element = createAudio();
  if (!element) return;
  applySettings(element, settings);
  started = true;
  try {
    await element.play();
  } catch {
    // 自动播放被拒绝或解码/加载失败：静默处理并标记不可用，不重试骚扰，不输出错误。
    failed = true;
    try {
      element.pause();
    } catch {
      // ignore
    }
  }
}

/**
 * 在应用启动时调用一次：仅在音频槽位可用且用户首次交互后尝试播放。
 * @param getSettings 读取当前 state.settings 的函数
 */
export function setupBgm(getSettings: () => AudioSettings): void {
  if (typeof window === "undefined") return;
  getSettingsRef = getSettings;
  if (!isBgmAvailable()) return;
  if (listenersBound) return;
  listenersBound = true;

  const onFirstInteraction = (): void => {
    window.removeEventListener("pointerdown", onFirstInteraction, true);
    window.removeEventListener("keydown", onFirstInteraction, true);
    void tryStart();
  };
  window.addEventListener("pointerdown", onFirstInteraction, true);
  window.addEventListener("keydown", onFirstInteraction, true);
}

/** 设置变更时同步到已创建的音频元素（尚未创建时等待首次交互读取最新设置）。 */
export function syncBgmSettings(settings: AudioSettings): void {
  if (!audio || failed) return;
  applySettings(audio, settings);
}
