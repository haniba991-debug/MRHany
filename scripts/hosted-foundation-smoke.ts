import assert from "node:assert/strict";

// Never start a listener, discover credentials, or call live providers in this test.
process.env.SKIP_SERVER_START = "1";
process.env.NODE_ENV = "production";
const { createApp } = await import("../server");
const { telegramBotManager } = await import("../src/bot/telegram.service");
const { ALLOWED_MIME_PREFIXES } = await import("../src/server/uploads");
const { isAuthorizedAdmin } = await import("../src/server/admin-auth");
const { RATE_LIMIT_WINDOW_MS, rateLimitMiddleware } = await import("../src/server/rate-limit");
globalThis.fetch = async () => { throw new Error("Unexpected network call"); };
for (const name of ["GEMINI_API_KEY", "TELEGRAM_BOT_TOKEN", "ADMIN_SECRET", "TELEGRAM_WEBHOOK_SECRET"]) delete process.env[name];

const bearer = "fixture-admin-secret-for-local-test-only";
const headers = (authorization = "") => ({ headers: { authorization } } as any);
assert.equal(isAuthorizedAdmin(headers(`Bearer ${bearer}`)), false);
for (const rejected of ["short", "REPLACE_DO_NOT_ACCEPT_THIS_PLACEHOLDER_SECRET"]) {
  process.env.ADMIN_SECRET = rejected;
  assert.equal(isAuthorizedAdmin(headers(`Bearer ${rejected}`)), false);
}
process.env.ADMIN_SECRET = bearer;
assert.equal(isAuthorizedAdmin(headers(`Bearer ${bearer}`)), true);
assert.equal(isAuthorizedAdmin(headers(bearer)), false);
assert.equal(isAuthorizedAdmin(headers(`Bearer ${bearer}x`)), false);
assert.equal(isAuthorizedAdmin({ ...headers(), body: { adminEmail: "qa@example.invalid" } }), false);
assert.equal(RATE_LIMIT_WINDOW_MS, 60000);
assert(ALLOWED_MIME_PREFIXES.includes("image/"));
assert(!ALLOWED_MIME_PREFIXES.includes("application/x-executable"));

let passed = 0;
let limited = false;
const limitResponse = { status(code: number) { assert.equal(code, 429); limited = true; return this; }, json() {} };
for (let attempt = 0; attempt < 46; attempt++) {
  rateLimitMiddleware({ ip: "198.51.100.40", headers: {} } as any, limitResponse as any, () => { passed++; });
}
assert.equal(passed, 45);
assert(limited);

const { app } = await createApp();
const exercise = async (method: "get" | "post", path: string, requestHeaders = {}, body = {}) => {
  const routes = (app as any)._router.stack.flatMap((layer: any) => layer.route ? [layer.route] : []);
  const route = routes.find((r: any) => r.methods[method] && (r.path === path || (Array.isArray(r.path) && r.path.includes(path))));
  assert(route, `Missing ${method} ${path}`);
  let result: { code: number; data?: any } = { code: 200 };
  const req = {
    ip: "198.51.100.150", headers: requestHeaders as Record<string, string>, body,
    header(key: string) { return this.headers[key]; },
  };
  const res = {
    status(code: number) { result.code = code; return this; },
    json(data: any) { result.data = data; return this; },
  };
  for (const layer of route.stack) {
    let next = false;
    await layer.handle(req, res, () => { next = true; });
    if (!next) break;
  }
  return result;
};
assert.equal((await exercise("get", "/healthz")).data.status, "alive");
assert.equal((await exercise("get", "/readyz")).data.status, "ready");
for (const endpoint of ["/api/admin/skills/toggle", "/api/telegram/connect", "/api/audit/run", "/api/telegram/webhook/register"]) {
  assert.equal((await exercise("post", endpoint)).code, 401);
}
const auth = { authorization: `Bearer ${bearer}` };
assert.equal((await exercise("post", "/api/admin/skills/toggle", auth, { skillId: "no-such-skill" })).code, 404);
assert.equal((await exercise("post", "/api/agent/execute", {}, { prompt: "synthetic", fileMimeType: "application/x-executable" })).code, 400);
const webhook = "/telegram/webhook";
assert.equal((await exercise("post", webhook)).code, 503);
process.env.TELEGRAM_WEBHOOK_SECRET = "fixture-webhook-secret";
assert.equal((await exercise("post", webhook)).code, 401);
const telegramAuth = { "x-telegram-bot-api-secret-token": "fixture-webhook-secret" };
assert.equal((await exercise("post", webhook, telegramAuth)).code, 400);
telegramBotManager.handleWebhookUpdate = async () => ({ accepted: true, status: "processed" });
assert.equal((await exercise("post", webhook, telegramAuth, { update_id: 12 })).data.status, "processed");
console.log("Hosted server: health/readiness, admin guards, rate/MIME constraints, webhook secret and mock accepted update.");
