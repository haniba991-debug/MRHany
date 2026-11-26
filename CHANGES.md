# Change summary
1. server.ts: admin auth now fails closed (no ADMIN_SECRET = denied), removed spoofable `adminEmail` body bypass, constant-time secret comparison, skills toggle route now always requires admin auth.
2. package.json: esbuild ^0.25 -> ^0.27 to fix `npm install` ERESOLVE conflict with vite 8.
3. src/bot/telegram.service.ts: fixed TypeScript error (`username` optional). `npm run lint` and `npm run build` now pass.
4. Added README.md.
5. Restructure: moved rate limiter, admin auth and upload MIME allowlist out of server.ts (now 361 lines) into src/server/rate-limit.ts, admin-auth.ts, uploads.ts. No behavior change. tsc and build pass.
Not changed (needs your decision): /api/telegram/connect and /api/audit/run have no admin auth; src/bot/telegram.service.ts (1200 lines), WorkspaceHub.tsx and gemini.service.ts are good next split candidates.
Notes for follow-up: Dockerfile uses `npm ci` but the repo has only bun.lock; commit a package-lock.json (generated, included in zip) or switch to `npm install`. firestore.rules lists model names (gemini-4-argon, gemini-3.8-flash) that look invalid. Admin UI must send the Bearer secret. In-memory rate limit does not span Cloud Run instances.
