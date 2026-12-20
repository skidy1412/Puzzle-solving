import { Router, type NextFunction, type Request, type Response } from "express";
import { sendError } from "../http.js";
import {
  hasChapterFlag,
  parseClueEmailRequest,
  resolveRequiredFlag,
} from "../services/clueMailValidator.js";
import type { ClueMailLogService } from "../services/clueMailService.js";
import type { ContentStore } from "../services/contentService.js";
import type { MailService } from "../services/mailService.js";
import { tokensEqual, type PlayerService } from "../services/playerService.js";
import type { SettlementService } from "../services/settlementService.js";
import { validateStatePayload } from "../services/stateValidator.js";
import type { PlayerRecord } from "../types.js";

/**
 * Bearer Token 鉴权。
 * - 缺少/格式错误的 Authorization → 401 UNAUTHORIZED
 * - 玩家不存在 → 404 PLAYER_NOT_FOUND
 * - token 不匹配 → 401 UNAUTHORIZED
 */
function authenticate(req: Request, res: Response, playerService: PlayerService): PlayerRecord | null {
  const header = req.header("authorization");
  const match = typeof header === "string" ? /^Bearer\s+(\S+)$/i.exec(header.trim()) : null;
  if (!match) {
    sendError(res, 401, "UNAUTHORIZED", "缺少或无效的身份凭证");
    return null;
  }
  const playerId = req.params.playerId ?? "";
  const player = playerService.findById(playerId);
  if (!player) {
    sendError(res, 404, "PLAYER_NOT_FOUND", "玩家不存在");
    return null;
  }
  if (!tokensEqual(player.token, match[1])) {
    sendError(res, 401, "UNAUTHORIZED", "身份凭证无效");
    return null;
  }
  return player;
}

export function createPlayersRouter(
  playerService: PlayerService,
  contentStore: ContentStore,
  clueMailLogService: ClueMailLogService,
  mailService: MailService,
  settlementService?: SettlementService,
): Router {
  const router = Router();

  // POST /api/players
  router.post("/", (_req, res) => {
    const created = playerService.createPlayer();
    res.status(201).json(created);
  });

  // GET /api/players/:playerId/state
  router.get("/:playerId/state", (req, res) => {
    const player = authenticate(req, res, playerService);
    if (!player) return;
    res.json(playerService.getState(player.id));
  });

  // PUT /api/players/:playerId/state
  router.put("/:playerId/state", (req, res) => {
    const player = authenticate(req, res, playerService);
    if (!player) return;
    const result = validateStatePayload(req.body);
    if (!result.ok) {
      sendError(res, 400, "INVALID_STATE", result.reason);
      return;
    }
    res.json(playerService.saveState(player.id, result.state));
  });

  // POST /api/players/:playerId/clue-email — 发送现实邮箱隐藏线索邮件
  // 隐私：邮箱仅在内存中用于本次发信；不写入数据库/存档/日志，不在响应中回显，发送后丢弃。
  router.post(
    "/:playerId/clue-email",
    (req: Request, res: Response, next: NextFunction): void => {
      const player = authenticate(req, res, playerService);
      if (!player) return;

      // 校验顺序（契约 3.9 + 8.4）：鉴权 → body 400 → 章节 404 → 前置条件 403 → 重复 409
      const parsed = parseClueEmailRequest(req.body);
      if (!parsed.ok) {
        sendError(res, 400, "INVALID_EMAIL", "邮箱格式不正确");
        return;
      }

      // chapterId 非法/为空/格式错误，或章节不存在 → 404 CHAPTER_NOT_FOUND
      const chapterId = parsed.chapterId;
      if (chapterId === null) {
        sendError(res, 404, "CHAPTER_NOT_FOUND", "章节不存在");
        return;
      }
      const chapter = contentStore.getChapter(chapterId);
      if (!chapter) {
        sendError(res, 404, "CHAPTER_NOT_FOUND", "章节不存在");
        return;
      }

      const { state } = playerService.getState(player.id);
      const requiredFlag = resolveRequiredFlag(chapter.clueEmail);
      if (!hasChapterFlag(state, chapterId, requiredFlag)) {
        sendError(res, 403, "KEY_INFO_NOT_FOUND", "请先找到关键信息");
        return;
      }

      if (clueMailLogService.hasSent(player.id, chapterId)) {
        sendError(res, 409, "CLUE_ALREADY_SENT", "该章节已发送过线索邮件");
        return;
      }

      const clueEmail = chapter.clueEmail;
      if (!clueEmail) {
        sendError(res, 500, "INTERNAL_ERROR", "线索邮件内容未配置");
        return;
      }

      if (!mailService.isConfigured()) {
        sendError(res, 503, "MAIL_NOT_CONFIGURED", "邮件服务尚未配置，请稍后重试");
        return;
      }

      // 发送前先占位；并发请求中只有同一玩家同一章节的一个能占位成功
      if (!clueMailLogService.tryReserve(player.id, chapterId)) {
        sendError(res, 409, "CLUE_ALREADY_SENT", "该章节已发送过线索邮件");
        return;
      }

      mailService
        .sendClueEmail(parsed.email, { subject: clueEmail.subject, text: clueEmail.text })
        .then(() => {
          res.status(200).json({ sent: true });
        })
        .catch(() => {
          // 发送失败：释放该章占位以便重试；不记录原始 SMTP 错误、邮箱或正文
          try {
            clueMailLogService.release(player.id, chapterId);
          } catch {
            // 忽略释放异常
          }
          if (!res.headersSent) {
            sendError(res, 502, "MAIL_SEND_FAILED", "邮件发送失败，请稍后重试");
          }
        })
        .catch(next);
    },
  );

  // POST /api/players/:playerId/settlement — 提交/刷新通关总成绩（M3 契约 9.4.2）
  if (settlementService) {
    router.post("/:playerId/settlement", (req, res) => {
      const player = authenticate(req, res, playerService);
      if (!player) return;
      const result = settlementService.submitSettlement(player.id);
      if (!result.ok) {
        // ACCOUNT_REQUIRED / NOT_ALL_CLEARED 均为 403
        sendError(res, 403, result.code, result.message);
        return;
      }
      res.json({ settlement: result.settlement, leaderboards: result.leaderboards });
    });
  }

  return router;
}
