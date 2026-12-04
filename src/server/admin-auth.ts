import type { Request } from "express";
import { timingSafeEqual } from "crypto";

export function isAuthorizedAdmin(req: Request): boolean {
  // The hosted foundation rejects unset, placeholder and short secrets.
  const expectedSecret = (process.env.ADMIN_SECRET || "").trim();
  const authHeader = req.headers.authorization || "";
  if (expectedSecret.length < 32 || expectedSecret.startsWith("REPLACE_") || !authHeader) return false;
  const expected = Buffer.from(`Bearer ${expectedSecret}`, "utf8");
  const supplied = Buffer.from(authHeader, "utf8");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}
