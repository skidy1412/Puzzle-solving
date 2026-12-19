import { Router } from "express";
import { sendError } from "../http.js";
import type { ContentStore } from "../services/contentService.js";
import { parseValidateRequest, validateAnswer } from "../services/validateService.js";

export function createChaptersRouter(contentStore: ContentStore): Router {
  const router = Router();

  // GET /api/chapters — 按 order 升序（ContentStore 已排序）
  router.get("/", (_req, res) => {
    res.json({ chapters: contentStore.getChapterList() });
  });

  // GET /api/chapters/:chapterId/content — 脱敏后的章节内容
  router.get("/:chapterId/content", (req, res) => {
    const content = contentStore.getPublicContent(req.params.chapterId);
    if (!content) {
      sendError(res, 404, "CHAPTER_NOT_FOUND", "章节不存在");
      return;
    }
    res.json(content);
  });

  // POST /api/chapters/:chapterId/validate — 校验谜题答案（不回显答案、不记录输入）
  router.post("/:chapterId/validate", (req, res) => {
    const chapter = contentStore.getChapter(req.params.chapterId);
    if (!chapter) {
      sendError(res, 404, "CHAPTER_NOT_FOUND", "章节不存在");
      return;
    }
    const payload = parseValidateRequest(req.body);
    if (!payload) {
      sendError(res, 400, "INVALID_REQUEST", "请求体必须包含非空字符串字段 puzzleId 与字符串字段 input");
      return;
    }
    const puzzle = chapter.puzzles.find((item) => item.id === payload.puzzleId);
    if (!puzzle) {
      sendError(res, 404, "PUZZLE_NOT_FOUND", "谜题不存在");
      return;
    }
    const success = validateAnswer(puzzle.answer, payload.input);
    res.json({ success });
  });

  return router;
}
