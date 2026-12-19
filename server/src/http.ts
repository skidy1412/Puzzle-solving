import type { Response } from "express";
import type { ErrorBody } from "./types.js";

/** 统一错误响应格式：{ error: { code, message } } */
export function sendError(res: Response, status: number, code: string, message: string): void {
  const body: ErrorBody = { error: { code, message } };
  res.status(status).json(body);
}
