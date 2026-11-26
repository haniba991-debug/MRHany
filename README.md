# Mr. Hany - Advanced AI Assistant

Bilingual (Arabic/English) AI assistant: React PWA + Express server + Telegram bot, powered by Gemini and Firebase. Analyzes documents/blueprints and generates Excel, Word, PDF and PowerPoint files.

## Stack
TypeScript, Express (`server.ts`), React 19 + Vite + Tailwind 4, Firebase (Firestore/Auth), `@google/genai`, grammY (Telegram).

## Layout
- `server.ts` - API routes, Telegram webhook, serves Vite in dev
- `src/server/` - rate-limit, admin-auth, upload MIME allowlist (extracted from server.ts)
- `src/agents/` - orchestrator and file generation agent
- `src/ai/` - Gemini service
- `src/bot/` - Telegram service and update dedup
- `src/generators/` - docx/xlsx/pdf/pptx generators
- `src/components/`, `src/App.tsx` - web UI
- `scripts/telegram-webhook.ts` - webhook set/info/delete helper
- `firestore.rules` - Firestore security rules

## Setup
1. `npm install`
2. `cp .env.example .env` and fill in real values (never commit `.env`):
   `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `ADMIN_SECRET`.
3. `npm run dev` (polling mode locally).
4. `npm run lint` and `npm run build` to check.

## Admin API
Admin routes require `Authorization: Bearer <ADMIN_SECRET>`. If `ADMIN_SECRET` is not set, admin routes are denied.

## Telegram webhook (production)
Set `TELEGRAM_WEBHOOK_URL` (HTTPS) and `TELEGRAM_WEBHOOK_SECRET`, then `npm run webhook:set`. See `CLOUD_RUN_DEPLOY.md`.
