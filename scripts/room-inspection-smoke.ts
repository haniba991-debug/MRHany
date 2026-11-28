import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Bot, InputFile } from "grammy";
import sharp from "sharp";
import { serverGemini } from "../src/ai/gemini.service";
import { agentOrchestrator } from "../src/agents/orchestrator";
import { telegramBotManager } from "../src/bot/telegram.service";
import { FileValidator } from "../src/generators/file-validator";
import { generateRoomInspectionWord, ROOM_REPORT_NOTE_LIMIT } from "../src/generators/room-inspection.generator";

const out = process.argv[2];
assert(out);
await mkdir(out, { recursive: true });
const dimensions = [[600, 1050], [1000, 500], [650, 900], [650, 900], [900, 900], [600, 1000], [630, 1000]];
const colors = ["#28536e", "#a35b40", "#5b7343", "#704a65", "#2f6f6f", "#735840", "#4a557b"];
const photos = await Promise.all(dimensions.map(([w,h], i) => sharp(Buffer.from(
  `<svg width="${w}" height="${h}"><rect width="100%" height="100%" fill="${colors[i]}"/><text x="50%" y="54%" fill="white" font-family="DejaVu Sans" font-size="160" text-anchor="middle">${i+1}</text></svg>`
)).jpeg().toBuffer()));
const manager = telegramBotManager as any;
let aiCalls = 0;
const noAi = async () => { aiCalls++; throw new Error("Unexpected AI call"); };
serverGemini.analyzeImage = noAi;
agentOrchestrator.execute = noAi;
manager.compactLongTermMemory = noAi;
globalThis.fetch = async () => { throw new Error("Unexpected network call"); };
manager.downloadTelegramFile = async (fileId: string) => photos[Number(fileId)];

const bot = new Bot("0:mock", { botInfo: {
  id: 1, is_bot: true, first_name: "QA", username: "mrhany_qa_bot",
  can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false,
  can_connect_to_business: false, has_main_web_app: false, has_topics_enabled: false,
  allows_users_to_create_topics: false, can_manage_bots: false, supports_join_request_queries: false,
} });
const user = { id: 42, is_bot: false, first_name: "QA" } as const;
const chat = { id: user.id, type: "private", first_name: user.first_name } as const;
let id = 0;
const replies: any[] = [];
const sent: Buffer[] = [];
let rejectDocument = false;
bot.api.config.use(async (_previous, method, payload: any) => {
  if (method === "sendMessage") replies.push(payload);
  else if (method === "sendDocument") {
    assert.equal(payload.chat_id, chat.id);
    assert(payload.document instanceof InputFile);
    assert.equal(payload.document.filename, "تقرير-ملاحظات-الغرف.docx");
    if (rejectDocument) {
      rejectDocument = false;
      return { ok: false, error_code: 400, description: "mock rejected document" } as any;
    }
    const bytes = await payload.document.toRaw();
    assert(bytes instanceof Uint8Array);
    sent.push(Buffer.from(bytes));
  } else throw new Error(`Unexpected method: ${method}`);
  return { ok: true, result: { message_id: ++id, date: 0, chat } } as any;
});
manager.registerHandlers(bot);
const message = async (extra: any) => {
  const message_id = ++id;
  await bot.handleUpdate({ update_id: message_id, message: { message_id, date: 0, chat, from: user, ...extra } });
};
const command = (text: string, extra = {}) => message({
  text, entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }], ...extra,
});
const image = (i: number, caption?: string) => message({
  photo: [{ file_id: String(i), file_unique_id: `fixture-${i}`, width: 100, height: 150 }], caption,
});
const batch = () => manager.userSessions.get(user.id)?.batchInspection;
await command("/batch rooms", { chat: { id: -10, type: "group", title: "QA group" } });
assert(!batch());
await command("/batch rooms معاينة تجريبية");
await image(0, "غير مصنفة");
assert.match(replies.at(-1).text, /حدّد الغرفة/);
assert.equal(batch().photos.length, 0);
await command("/room 708 | الدولاب");
await image(0, "ط".repeat(ROOM_REPORT_NOTE_LIMIT + 1));
assert.match(replies.at(-1).text, /اختصر الملاحظة/);

let start!: () => void;
let release!: () => void;
const waiting = new Promise<void>(resolve => { start = resolve; });
const gate = new Promise<void>(resolve => { release = resolve; });
manager.downloadTelegramFile = async (i: string) => {
  if (i === "0") { start(); await gate; }
  return photos[Number(i)];
};
const longest = "معالجة الفاصل عند حافة الباب ومراجعة التشطيب قرب المقبض. ".repeat(12).slice(0, ROOM_REPORT_NOTE_LIMIT);
const slower = image(0, longest);
await waiting;
await image(1, "ملاحظة الصورة الثانية");
await command("/room 701 | الباب");
assert.equal(batch().rooms.section.room, "708");
await command("/finish");
assert.equal(sent.length, 0);
release();
await slower;
for (const i of [2, 3, 4]) await image(i, i === 3 ? undefined : `ملاحظة رقم ${i + 1}`);
await command("/room 701A | باب الحمام");
await image(6, "ملاحظة للباب في غرفة ثانية");
await command("/room 708 | طاولة المكتب");
await image(5, "ملاحظة الطاولة");
await command("/batch photos");
assert.equal(batch().photos.length, 7);
await command("/finish pdf");
assert.equal(sent.length, 0);
rejectDocument = true;
await command("/finish");
assert.equal(batch().photos.length, 7);
assert.match(replies.at(-1).text, /لم يُرسل/);
await command("/finish rooms");
assert.equal(sent.length, 1);
assert.equal(batch(), undefined);
assert((await FileValidator.validatePhotoDocx(sent[0], 7)).valid);
assert.equal(aiCalls, 0);
await writeFile(join(out, "room-report-7.docx"), sent[0]);

// Maximum-size visible labels/notes must still fit two rows on a single page.
const fullNotes = Array.from({ length: 4 }, (_, index) => ({
  buffer: photos[0], width: dimensions[0][0], height: dimensions[0][1], messageId: index + 1,
  section: { room: "8".repeat(24), item: "وصف عنصر تجريبي طويل لاختبار التفاف عنوان الباب" },
  note: longest,
}));
await writeFile(join(out, "room-max-label.docx"), await generateRoomInspectionWord(
  fullNotes, "تقرير معاينة تجريبي لاختبار العنوان الطويل في صفحة الغلاف".repeat(2).slice(0, 90), true));

const large = Array.from({ length: 457 }, (_, index) => {
  const photo = photos[index % photos.length];
  const [width, height] = dimensions[index % photos.length];
  const data = randomBytes(33_000);
  const comment = Buffer.from([0xff, 0xfe, (data.length + 2) >> 8, (data.length + 2) & 255]);
  return {
  buffer: Buffer.concat([photo.subarray(0, 2), comment, data, photo.subarray(2)]), width, height, messageId: index + 1,
  section: { room: String(708 - Math.floor(index / 60)), item: ["دولاب", "باب الحمام", "طاولة المكتب"][Math.floor((index % 60) / 20)] },
  note: `ملاحظة تجريبية ${index + 1}`,
  };
});
const largeDocx = await generateRoomInspectionWord(large, undefined, true);
console.log("After packing MiB", Math.round(process.resourceUsage().maxRSS / 1024), Math.round(process.memoryUsage().rss / 1024 ** 2));
assert((await FileValidator.validatePhotoDocx(largeDocx, 457)).valid);
await writeFile(join(out, "room-report-scale-457.docx"), largeDocx);
console.log("Room report: private Telegram commands, 2 rooms, 3 sections, 7 photos, upload order, wait, retry, no AI, and 457-image DOCX parsed.");

console.log("Peak RSS MiB", Math.round(process.resourceUsage().maxRSS / 1024));
