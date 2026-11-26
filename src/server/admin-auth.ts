import type { Request } from "express";
import { timingSafeEqual } from "crypto";

export function isAuthorizedAdmin(req: Request): boolean {
  // Fail closed: if ADMIN_SECRET is not configured, no admin action is allowed.
  const expectedSecret = process.env.ADMIN_SECRET;
  if (!expectedSecret) return false;
  const authHeader = req.headers.authorization || "";
  const expected = Buffer.from(`Bearer ${expectedSecret}`);
  const provided = Buffer.from(authHeader);
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}
