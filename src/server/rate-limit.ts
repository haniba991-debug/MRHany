import type { Request, Response, NextFunction } from "express";

// Simple in-memory rate limiter per IP (Security requirement #14)
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
export const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQ = 45;

export function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
  const ip = req.ip || req.headers["x-forwarded-for"]?.toString() || "local";
  const now = Date.now();
  const entry = rateLimitMap.get(ip);
  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return next();
  }
  entry.count += 1;
  if (entry.count > RATE_LIMIT_MAX_REQ) {
    return res.status(429).json({
      error: "تم تجاوز الحد المسموح به للطلبات في الدقيقة. يرجى الانتظار قليلاً والمحاولة مجدداً.",
    });
  }
  return next();
}
