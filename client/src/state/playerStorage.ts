/**
 * 本地玩家凭证读写（M3 契约 9.1.3）。
 * localStorage["puzzle-computer:player"] = { playerId, token, username? }。
 * - 旧记录（仅 playerId/token，无 username）仍视为已登录，username 缺省显示“匿名玩家”。
 * - 只在本地保存凭证与用户名；绝不保存密码。
 */

export const PLAYER_STORAGE_KEY = "puzzle-computer:player";

export interface StoredPlayer {
  playerId: string;
  token: string;
  /** M3：账号显示名；旧匿名记录 / 匿名玩家无此字段。 */
  username?: string;
}

function getStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** 读取本地凭证；缺失/损坏/缺字段时返回 null（旧记录兼容无 username）。 */
export function readStoredPlayer(): StoredPlayer | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(PLAYER_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (typeof record.playerId !== "string" || record.playerId.length === 0) return null;
    if (typeof record.token !== "string" || record.token.length === 0) return null;
    const username =
      typeof record.username === "string" && record.username.trim().length > 0
        ? record.username.trim()
        : undefined;
    const player: StoredPlayer = { playerId: record.playerId, token: record.token };
    if (username) player.username = username;
    return player;
  } catch {
    return null;
  }
}

/** 写入本地凭证（仅挑选凭证字段，忽略任何额外属性，避免密码等被写入）。 */
export function writeStoredPlayer(player: StoredPlayer): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    const record: StoredPlayer = { playerId: player.playerId, token: player.token };
    if (typeof player.username === "string" && player.username.trim().length > 0) {
      record.username = player.username.trim();
    }
    storage.setItem(PLAYER_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // localStorage 不可用时忽略（仅影响刷新后的玩家标识复用）
  }
}

/** 清除本地凭证（切换账号/退出登录、或凭证失效时调用；不影响服务端数据）。 */
export function clearStoredPlayer(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(PLAYER_STORAGE_KEY);
  } catch {
    // ignore
  }
}
