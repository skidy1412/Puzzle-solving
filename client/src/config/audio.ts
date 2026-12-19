/**
 * 背景音乐配置（SET-01）。
 * 音频文件槽位：client/public/audio/bgm.mp3（用户后续提供，Vite 原样复制到 /audio/bgm.mp3）。
 * 换曲/扩展多曲时只改这里的配置与素材文件。
 */
export interface BgmConfig {
  src: string;
  loop: boolean;
  defaultVolume: number;
}

export const bgmConfig: BgmConfig = {
  src: "/audio/bgm.mp3",
  loop: true,
  defaultVolume: 0.5,
};
