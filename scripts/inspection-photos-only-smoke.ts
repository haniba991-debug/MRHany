import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Bot, InputFile } from "grammy";
import sharp from "sharp";
import { serverGemini } from "../src/ai/gemini.service";
import { agentOrchestrator } from "../src/agents/orchestrator";
import { telegramBotManager } from "../src/bot/telegram.service";
import { DocxGenerator } from "../src/generators/docx.generator";
import { FileValidator } from "../src/generators/file-validator";

const destination = process.argv[2];
assert(destination);
await mkdir(destination, { recursive: true });

const photos = await Promise.all([
  [1200, 650, "#366c89"], [500, 1200, "#c87640"], [900, 900, "#557e62"], [1200, 650, "#8059a1"],
].map(([width, height, color], i) => sharp(Buffer.from(
  `<svg width="${width}" height="${height}"><rect width="100%" height="100%" fill="${color}"/><text x="50%" y="50%" fill="white" font-family="DejaVu Sans" font-size="120" text-anchor="middle">${i + 1}</text></svg>`
)).jpeg().toBuffer()));
const repeated = { photoNumber: 1, imageBase64: photos[0].toString("base64"), note: "Never include this caption", caption: "Nor this" };
const repeatDocx = await DocxGenerator.generatePhotosOnly(Array(5).fill(repeated), true);
assert((await FileValidator.validatePhotoDocx(repeatDocx, 5)).valid);
assert(!(await FileValidator.validatePhotoDocx(repeatDocx, 4)).valid);
assert(!(await FileValidator.validatePhotoDocx(Buffer.from("broken"), 5)).valid);
assert(!(await FileValidator.validatePhotoDocx(await DocxGenerator.generate({ title: "No photos", executiveSummary: "", sections: [] }), 1)).valid);
await writeFile(join(destination, "photos-repeated-5.docx"), repeatDocx);

// Actual registered command/callback handlers with Telegram transport fully mocked.
const manager = telegramBotManager as any;
manager.downloadTelegramFile = async (fileId: string) => photos[Number(fileId)];
let aiCalls = 0;
const noAi = async () => { aiCalls++; throw new Error("Unexpected AI call"); };
serverGemini.analyzeImage = noAi;
agentOrchestrator.execute = noAi;
manager.compactLongTermMemory = noAi;
globalThis.fetch = async () => { throw new Error("Unexpected network call"); };
const bot = new Bot("0:mock", { botInfo: {
  id: 1, is_bot: true, first_name: "QA", username: "mrhany_qa_bot",
  can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false,
  can_connect_to_business: false, has_main_web_app: false,
  has_topics_enabled: false, allows_users_to_create_topics: false, can_manage_bots: false, supports_join_request_queries: false,
  supports_guest_queries: false, needs_inline_query_location: false, has_topic_sidebar: false,
} });
const user = { id: 42, is_bot: false, first_name: "QA" } as const;
const chat = { id: user.id, type: "private", first_name: user.first_name } as const;
let id = 0;
const replies: any[] = [];
const sent: Array<{ data: Buffer; name?: string; caption?: string }> = [];
let failNextDocument = false;
bot.api.config.use(async (_prev, method, payload: any) => {
  if (method === "sendMessage") replies.push(payload);
  else if (method === "sendDocument") {
    assert(payload.document instanceof InputFile);
    if (failNextDocument) {
      failNextDocument = false;
      return { ok: false, error_code: 400, description: "mock attachment rejected" } as any;
    }
    const bytes = await payload.document.toRaw();
    assert(bytes instanceof Uint8Array);
    sent.push({ data: Buffer.from(bytes), name: payload.document.filename, caption: payload.caption });
  } else if (method !== "answerCallbackQuery") {
    throw new Error(`Unexpected Telegram API call: ${method}`);
  }
  return { ok: true, result: { message_id: ++id, date: 0, chat } } as any;
});
manager.registerHandlers(bot);
const message = async (extra: any) => {
  const message_id = ++id;
  await bot.handleUpdate({ update_id: message_id, message: { message_id, date: 0, chat, from: user, ...extra } });
};
const command = (text: string) => message({
  text, entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }],
});
const image = (index: number) => message({
  photo: [{ file_id: String(index), file_unique_id: `test-${index}`, width: 30, height: 40 }],
  caption: "secret fixture caption that must not appear in photos only",
});
const callback = async (data: string) => {
  const update_id = ++id;
  await bot.handleUpdate({ update_id, callback_query: {
    id: String(update_id), from: user, chat_instance: "mock", data,
    message: { message_id: 1, chat, date: 1, text: "mock" },
  } });
};
await command("/batch");
await command("/finish");
let menu = replies.at(-1).reply_markup.inline_keyboard[0];
assert.deepEqual(menu.map((b: any) => b.text), ["صور فقط", "تقرير Word"]);
const staleButton = menu[0].callback_data;
await command("/batch");
await callback(staleButton);
assert.equal(sent.length, 0);
for (let i = 0; i < 4; i++) await image(i);
await command("/finish");
menu = replies.at(-1).reply_markup.inline_keyboard[0];
failNextDocument = true;
await callback(menu[0].callback_data);
assert.equal(sent.length, 0);
assert.equal(manager.userSessions.get(user.id).batchInspection.photos.length, 4);
await command("/finish صور فقط");
assert.equal(sent.length, 1);
assert.equal(sent[0].name, "صور-فقط.docx");
assert.equal(sent[0].caption, undefined);
assert((await FileValidator.validatePhotoDocx(sent[0].data, 4)).valid);
await writeFile(join(destination, "photos-ar-4.docx"), sent[0].data);

await callback("lang_en");
await command("/batch");
await command("/finish");
assert.deepEqual(replies.at(-1).reply_markup.inline_keyboard[0].map((b: any) => b.text), ["Photos only", "Word report"]);
await command("/batch photos");
await message({ text: "A stray message should not enter AI or history" });
await message({ document: { file_id: "no-download", file_unique_id: "qa-pdf", mime_type: "application/pdf", file_name: "invalid.pdf" } });
await command("/finish word");
assert.match(replies.at(-1).text, /photos-only batch/);
for (let i = 0; i < 4; i++) await image(i);
let signalDownload!: () => void;
let releaseDownload!: () => void;
const downloadStarted = new Promise<void>((resolve) => { signalDownload = resolve; });
const release = new Promise<void>((resolve) => { releaseDownload = resolve; });
manager.downloadTelegramFile = async () => {
  signalDownload();
  await release;
  return photos[0];
};
const pendingImage = image(0);
await downloadStarted;
await command("/finish photos");
assert.match(replies.at(-1).text, /still uploading/);
assert.equal(sent.length, 1);
releaseDownload();
await pendingImage;
await command("/finish photos");
assert.equal(sent.length, 2);
assert.equal(sent[1].name, "photos-only.docx");
assert.equal(sent[1].caption, undefined);
assert((await FileValidator.validatePhotoDocx(sent[1].data, 5)).valid);
await writeFile(join(destination, "photos-en-5.docx"), sent[1].data);
const session = manager.userSessions.get(user.id);
assert.equal(session.batchInspection, undefined);
assert.deepEqual(session.history, []);
assert.equal(aiCalls, 0);
console.log("Mock Telegram: Arabic/English options, stale button, retry, real 4/5-photo attachments, repeated image validator, no AI/history.");
