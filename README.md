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
Admin routes require `Authorization: Bearer <ADMIN_SECRET>`. Admin routes are denied if `ADMIN_SECRET` is unset, a replacement placeholder, or fewer than 32 characters.

## Telegram webhook (production)
Set `TELEGRAM_WEBHOOK_URL` (HTTPS) and `TELEGRAM_WEBHOOK_SECRET`, then `npm run webhook:set`. See `CLOUD_RUN_DEPLOY.md`.


## Hosted Telegram photo batches

In the bot's private chat, use `/batch`, send each photo and wait for its receipt, then use `/finish` to choose **Photos only** or **Word report**. Photos only is local formatting and does not call Gemini. The Word report uses visible evidence and notes from the current batch; it is preliminary, not a final acceptance. Each photo has its own editable note area.

Existing Firestore history and saved references remain supported. The Word batch uses the built-in report structure rather than unverified text from a saved sample; other existing reference workflows are unchanged. Temporary batch photos are not stored in Firestore.

The existing Render Free Docker configuration, health checks, webhook settings and dependency lock need not change for this update. See `FREE_HOSTING_DEPLOY.md` for the hosted configuration.
