import { Router } from "express";

/** GET /api/health → { status: "ok" } */
export function createHealthRouter(): Router {
  const router = Router();
  router.get("/", (_req, res) => {
    res.json({ status: "ok" });
  });
  return router;
}
