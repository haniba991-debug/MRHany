import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Bot, InputFile } from "grammy";
import mammoth from "mammoth";
import sharp from "sharp";
import { serverGemini } from "../src/ai/gemini.service";
import { agentOrchestrator } from "../src/agents/orchestrator";
import { telegramBotManager } from "../src/bot/telegram.service";
import { telegramSessionStore } from "../src/bot/telegram-session-store";
import { DocxGenerator } from "../src/generators/docx.generator";
import { FileValidator } from "../src/generators/file-validator";

const path = process.argv[2];
assert(path);
await mkdir(path, { recursive: true });
const synthetic = await sharp({ create: { width: 300, height: 200, channels: 3, background: "navy" } }).jpeg().toBuffer();
const manager = telegramBotManager as any;
const user = { id: 42, is_bot: false, first_name: "QA" } as const;
const privateChat = { id: user.id, type: "private", first_name: user.first_name } as const;
const wrongPrivate = { id: 777, type: "private", first_name: "wrong peer" } as const;
const group = { id: -88, type: "group", title: "synthetic group" } as const;
const otherGroup = { id: -99, type: "supergroup", title: "another synthetic group", is_forum: true } as const;
const otherUser = { id: 43, is_bot: false, first_name: "Different QA user" } as const;
type FixtureChat = typeof privateChat | typeof wrongPrivate | typeof group | typeof otherGroup;

globalThis.fetch = async () => { throw new Error("Unexpected network request"); };
let storageCalls: string[] = [];
let storedSession: any = {
  language: "en", history: [{ role: "user", content: "PRIOR_ROOM_319 bathroom doors" }],
  memorySummary: "PRIOR_MEMORY_ROOM_642 bathroom mirrors", memoryTopics: [],
  referenceTemplate: { fileName: "PRIOR_TEMPLATE_512.docx", blueprint: "PRIOR_TEMPLATE_ROOM_512", savedAt: 1 },
  updatedAt: 0,
};
let nextDeleteBarrier: Promise<void> | undefined;
let deleteStarted: (() => void) | undefined;
telegramSessionStore.load = async () => { storageCalls.push("load"); return structuredClone(storedSession); };
telegramSessionStore.save = async (_uid, session) => {
  storageCalls.push("save");
  const { batchInspection: _, awaitingReference: __, ...persistent } = session as any;
  storedSession = structuredClone(persistent);
};
telegramSessionStore.delete = async () => {
  storageCalls.push("delete");
  deleteStarted?.();
  if (nextDeleteBarrier) await nextDeleteBarrier;
  storedSession = null;
};

let downloads = 0;
manager.downloadTelegramFile = async () => { downloads++; return synthetic; };
let analyzeCalls = 0;
let analyze: (prompt: string, count: number) => string | Promise<string> = () => "No visible defects in the current images.";
serverGemini.analyzeImage = (async (params: any) => {
  analyzeCalls++;
  return { text: await analyze(params.prompt, params.images?.length ?? 0) };
}) as any;
const generationInputs: any[] = [];
const realOrchestrator = agentOrchestrator.execute.bind(agentOrchestrator);
let resultMode: "valid" | "missing" | "wrong" = "valid";
agentOrchestrator.execute = (async (params: any) => {
  generationInputs.push(params);
  if (params.prompt.startsWith("GROUP_")) return { replyText: "Ordinary group response", needsClarification: false };
  if (resultMode === "missing") return { replyText: "No document produced" };
  const hasCurrentRoom = params.prompt.includes("CURRENT_ROOM_824");
  return {
    replyText: hasCurrentRoom ? "Current ROOM_824 preliminary findings" : "Location unspecified. Preliminary review.",
    generatedFile: {
      fileType: resultMode === "wrong" ? "pdf" : "docx",
      fileName: "synthetic-inspection.docx",
      structuredSpec: {
        title: hasCurrentRoom ? "Current ROOM_824 wardrobe" : "Inspection (location unspecified)",
        departmentOrLocation: hasCurrentRoom ? "ROOM_824" : "Location unspecified",
        executiveSummary: "Preliminary visual review only; no visible defects in the currently supplied photos.",
        sections: [{ heading: "Inspection scope", paragraphs: ["Synthetic photos, current batch only."] }],
        tableHeaders: ["Current item", "Note"],
        tableRows: [[hasCurrentRoom ? "ROOM_824 wardrobe" : "Location unspecified", "No visible defects"]],
      },
    },
  };
}) as any;

const bot = new Bot("0:mock", { botInfo: {
  id: 1, is_bot: true, first_name: "QA", username: "mrhany_qa_bot",
  can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false,
  can_connect_to_business: false, has_main_web_app: false,
  has_topics_enabled: false, allows_users_to_create_topics: false, can_manage_bots: false, supports_join_request_queries: false,
}});
const api: Array<{ method: string; text?: string; chatId?: number }> = [];
const docs: Buffer[] = [];
let id = 0;
let failSend = false;
let failFollowup = false;
bot.api.config.use(async (_prev, method, payload: any) => {
  api.push({ method, text: payload.text, chatId: payload.chat_id });
  const failure = () => ({ ok: false, error_code: 400, description: "synthetic rejection" }) as any;
  if (method === "sendDocument") {
    if (failSend) { failSend = false; return failure(); }
    assert(payload.document instanceof InputFile);
    const raw = await payload.document.toRaw();
    assert(raw instanceof Uint8Array);
    docs.push(Buffer.from(raw));
  }
  if (failFollowup && (method === "editMessageText" || (method === "sendMessage" && /Current ROOM|Location unspecified/.test(payload.text)))) return failure();
  return { ok: true, result: { message_id: ++id, date: 0, chat: privateChat } } as any;
});
manager.registerHandlers(bot);

const send = async (extra: any, chat: FixtureChat = privateChat, from = user as typeof user | typeof otherUser) => {
  const message_id = ++id;
  await bot.handleUpdate({ update_id: message_id, message: { message_id, date: 0, chat, from, ...extra } });
};
const command = (text: string, chat: FixtureChat = privateChat) => send({
  text, entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }],
}, chat);
const image = (caption?: string, chat: FixtureChat = privateChat) => send({
  photo: [{ file_id: "synthetic-id", file_unique_id: "synthetic-id", width: 300, height: 200 }], caption,
}, chat);
const callback = async (data: string, chat?: FixtureChat, inline = false) => {
  const update_id = ++id;
  await bot.handleUpdate({ update_id, callback_query: {
    id: String(update_id), from: user, chat_instance: "synthetic", data,
    ...(inline ? { inline_message_id: "mock-inline" }
      : { message: { message_id: 1, chat: chat ?? privateChat, date: 1, text: "mock" } }),
  } });
};
const batch = () => manager.userSessions.get(user.id)?.batchInspection;
const active = () => manager.userSessions.get(user.id);
const fill = async (count = 4, note?: string) => {
  await command("/batch");
  for (let i = 0; i < count; i++) await image(note);
  return batch();
};
const noSuccess = (from: number) => assert(!api.slice(from).some((e) => /report sent|أُرسل/.test(e.text ?? "")));
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => { resolve = r; });
  return { promise, resolve };
};

// A bad direct peer or inline update still cannot access dispatch or Firestore.
const privateBatch = await fill(4, "CURRENT_ROOM_824 wardrobe");
const historyBefore = active().history.length;
const privateBefore = JSON.stringify(active());
const n = api.length, saveCount = storageCalls.length, downloadCount = downloads;
for (const cmd of ["/batch", "/finish word", "/saveref", "/forgetref", "/history", "/clear"]) await command(cmd, wrongPrivate);
await image("Bad private caption", wrongPrivate);
await callback("cmd_clear", wrongPrivate);
await callback("cmd_clear", undefined, true);
assert.equal(api.length, n);

// Same sender, another sender, other group and another topic use independent histories.
// A genuine registered group command and media dispatch still reach the ordinary bot.
for (const cmd of ["/start", "/help", "/settings", "/image"]) await command(cmd, group);
await command("/word GROUP_inline_word", group);
await image("GROUP_image", group);
await send({ text: "GROUP_current" }, group);
assert.equal(generationInputs[1].explicitSkill, "ImageSkill");
assert.equal(generationInputs[1].fileMimeType, "image/jpeg");
assert.equal(generationInputs[0].explicitSkill, "WordSkill");
assert.equal(downloads, downloadCount + 1);
assert.match(JSON.stringify(generationInputs.at(-1).history), /GROUP_image/);
await send({ text: "GROUP_second_sender" }, group, otherUser);
await send({ text: "GROUP_second_group", message_thread_id: 7 }, otherGroup);
await send({ text: "GROUP_second_topic", message_thread_id: 8 }, otherGroup);
for (const input of generationInputs.slice(-3)) assert.deepEqual(input.history, []);
for (const input of generationInputs) assert.doesNotMatch(JSON.stringify(input), /PRIOR_|CURRENT_ROOM_824/);
assert(api.some((entry) => entry.chatId === group.id && entry.text === "Ordinary group response"));
await command("/history", group);
assert.match(api.at(-1)?.text ?? "", /GROUP_current/);
await callback("menu_history", group);
assert.match(api.at(-1)?.text ?? "", /GROUP_current/);
const deniedStart = api.length;
for (const cmd of ["/batch", "/batch photos", "/finish word", "/finish photos", "/cancelbatch", "/saveref", "/refs", "/forgetref", "/memory"]) await command(cmd, group);
await callback(`inspection:${privateBatch.id}:photos`, group);
await callback(`inspection:${privateBatch.id}:word`, group);
assert.equal(api.slice(deniedStart).filter((entry) => /private chat only/.test(entry.text ?? "")).length, 11);
assert.equal(analyzeCalls, 0);
await callback("cmd_clear", group);
await command("/history", group);
assert.doesNotMatch(api.at(-1)?.text ?? "", /GROUP_current/);
assert(!manager.groupSessions.has(`group:${group.id}:topic:0:user:${user.id}`) || !manager.groupSessions.get(`group:${group.id}:topic:0:user:${user.id}`).history.length);
assert(manager.groupSessions.get(`group:${group.id}:topic:0:user:${otherUser.id}`).history.length);
assert.equal(storageCalls.length, saveCount);
assert.equal(batch(), privateBatch);
assert.equal(active().history.length, historyBefore);
assert.equal(JSON.stringify(active()), privateBefore);
assert.equal(docs.length, 0);
generationInputs.length = 0;
downloads = downloadCount;

// Even in a valid private chat, a batch with a nonmatching stored origin cannot export,
// receive photos, or be canceled. Restore this deliberate fixture before continuing.
privateBatch.chatId = wrongPrivate.id;
await command("/finish word");
await command("/finish photos");
await command("/cancelbatch");
await image("must not append");
assert.equal(batch(), privateBatch);
assert.equal(batch().photos.length, 4);
assert.equal(downloads, downloadCount);
assert.equal(docs.length, 0);
privateBatch.chatId = privateChat.id;

// Whitespace analysis cannot produce any inspection report, but explicit no defects can.
let step = api.length;
analyze = () => "  \n ";
await command("/finish word");
assert.equal(generationInputs.length, 0);
assert.equal(batch(), privateBatch);
assert.equal(batch().processing, false);
assert.equal(active().history.length, historyBefore);
noSuccess(step);

analyze = () => "No visible defects in photo 1–4; this is a preliminary visual review.";
for (const mode of ["missing", "wrong"] as const) {
  step = api.length;
  resultMode = mode;
  await command("/finish word");
  assert.equal(docs.length, 0);
  assert.equal(batch(), privateBatch);
  assert.equal(batch().processing, false);
  noSuccess(step);
}
resultMode = "valid";
const validate = FileValidator.validatePhotoDocx;
FileValidator.validatePhotoDocx = (async (buffer, count) => validate.call(FileValidator, buffer, count + 1));
await command("/finish word");
assert.equal(docs.length, 0);
assert.equal(batch(), privateBatch);
FileValidator.validatePhotoDocx = validate;

// Both Clear routes refuse while an export holds the lock.
const analyzeStarted = deferred(), resumeAnalysis = deferred();
analyze = async () => { analyzeStarted.resolve(); await resumeAnalysis.promise; return "No visible defects in current batch."; };
failSend = true;
const inFlight = command("/finish word");
await analyzeStarted.promise;
const deleteCount = storageCalls.filter((e) => e === "delete").length;
await command("/clear");
await callback("cmd_clear");
assert.equal(storageCalls.filter((e) => e === "delete").length, deleteCount);
assert.equal(api.filter((e) => e.text?.includes("Retry Clear")).length, 2);
assert.equal(batch(), privateBatch);
resumeAnalysis.resolve();
await inFlight;
assert.equal(batch(), privateBatch);
assert.equal(batch().processing, false);

failFollowup = true;
step = api.length;
await callback(`inspection:${privateBatch.id}:word`);
assert.equal(docs.length, 1);
assert.equal(batch(), undefined);
const sendsAndStatus = api.slice(step).filter((e) => e.method === "sendDocument" || /Word report sent/.test(e.text ?? ""));
assert.deepEqual(sendsAndStatus.map((e) => e.method), ["sendDocument", "editMessageText"]);
assert(!api.slice(step).some((e) => /delivery wasn't confirmed/.test(e.text ?? "")));
await callback(`inspection:${privateBatch.id}:word`);
await command("/finish word");
assert.equal(docs.length, 1);
failFollowup = false;
assert((await FileValidator.validatePhotoDocx(docs[0], 4)).valid);
const actual = (await mammoth.extractRawText({ buffer: docs[0] })).value;
assert.match(actual, /ROOM_824/);
assert.doesNotMatch(actual, /PRIOR_|319|642|512/);
await writeFile(join(path, "word-release-current-room.docx"), docs[0]);
for (const args of generationInputs) {
  assert(!("history" in args));
  assert(!("memoryContext" in args));
  assert.doesNotMatch(args.prompt, /PRIOR_|319|642|512/);
}

const emptyRoomBatch = await fill(4);
await command("/finish word");
assert.equal(docs.length, 2);
const noRoom = (await mammoth.extractRawText({ buffer: docs[1] })).value;
assert.match(noRoom, /Location unspecified/i);
assert.doesNotMatch(noRoom, /824|PRIOR_/);
assert.doesNotMatch(generationInputs.at(-1).prompt, /824|PRIOR_/);
assert.notEqual(emptyRoomBatch, privateBatch);

const partial = await fill(11);
analyze = (_prompt, count) => count === 10 ? "No visible defects in first group." : "  ";
const analyzedBeforePartial = analyzeCalls;
const computedBeforePartial = generationInputs.length;
step = api.length;
await command("/finish word");
assert.equal(analyzeCalls, analyzedBeforePartial + 2);
assert.equal(generationInputs.length, computedBeforePartial);
assert.equal(batch(), partial);
assert.equal(batch().photos.length, 11);
assert.equal(batch().processing, false);
noSuccess(step);
await command("/finish photos");
assert.equal(analyzeCalls, analyzedBeforePartial + 2);
assert.equal(docs.length, 3);
assert((await FileValidator.validatePhotoDocx(docs[2], 11)).valid);

// Run the real agent, file generator, and Gemini prompt builder. Only its transport
// is stubbed, so zero and one observations exercise the final instructions.
const modelPrompts: string[] = [];
(serverGemini as any).getClient = () => ({
  models: {
    generateContent: async ({ contents }: { contents: unknown }) => {
      assert.equal(typeof contents, "string");
      const finalPrompt = contents as string;
      modelPrompts.push(finalPrompt);
      const one = finalPrompt.includes("ONE_VISIBLE_MARK_4");
      return {
        text: JSON.stringify({
          title: "Current room 824 wardrobe",
          departmentOrLocation: "Current room 824",
          executiveSummary: one
            ? "One visible marker in photo 4. This review is preliminary."
            : "No visible defects in these synthetic photos. Review is preliminary.",
          sections: [{ heading: "Inspection scope", paragraphs: ["Only the four current examples."] }],
          tableTitle: "Observed items",
          tableHeaders: ["Photo", "Finding"],
          tableRows: one ? [["4", "Visible marked spot"]] : [],
        }),
        usageMetadata: { promptTokenCount: 1 },
      };
    },
  },
});
agentOrchestrator.execute = realOrchestrator;
for (const one of [false, true]) {
  analyze = () => one
    ? "ONE_VISIBLE_MARK_4: one marked spot in photo 4; no other supported observations."
    : "No visible defects in the four current images.";
  await fill(4, "CURRENT_ROOM_824 wardrobe");
  await command("/finish word");
  const finalPrompt = modelPrompts.at(-1)!;
  assert.match(finalPrompt, /tableRows must contain exactly the number of distinct, supported observations/);
  assert.match(finalPrompt, /There is no minimum or target row count/);
  assert.match(finalPrompt, /set tableRows to \[\]/);
  assert.match(finalPrompt, /Include the corresponding photo number/);
  assert.match(finalPrompt, /CURRENT_ROOM_824/);
  assert.match(finalPrompt, one ? /ONE_VISIBLE_MARK_4/ : /No visible defects in the four current images/);
  assert.doesNotMatch(finalPrompt, /5 to 8|PRIOR_|319|642|512|Additional Context from Conversation/);
  assert.equal(docs.length, one ? 5 : 4);
  const generated = docs.at(-1)!;
  assert((await FileValidator.validatePhotoDocx(generated, 4)).valid);
  const finalReport = (await mammoth.extractRawText({ buffer: generated })).value;
  assert.match(finalReport, /824/);
  assert.doesNotMatch(finalReport, /PRIOR_|319|642|512/);
  if (one) assert.match(finalReport, /Visible marked spot/);
  else assert.doesNotMatch(finalReport, /Observed items|Visible marked spot/);
  await writeFile(join(path, one ? "word-release-one-observation.docx" : "word-release-final-model-boundary.docx"), generated);
}
assert.equal(modelPrompts.length, 2);

for (const fileType of ["word", "pdf", "excel"] as const) {
  await serverGemini.generateStructuredFileSpec({ fileType, prompt: "Generic planning document for synthetic verification", language: "en" });
  const generic = modelPrompts.at(-1)!;
  assert.doesNotMatch(generic, /There is no minimum or target row count/);
  if (fileType === "excel") assert.match(generic, /Dynamic Excel Architect/);
  else assert.match(generic, /5 to 8 detailed tableRows/);
}

// Photos Only holds the same Clear lock and cannot restore stale source state.
const photoBatch = await fill(4);
const photosStarted = deferred(), resumePhotos = deferred();
const generatePhotos = DocxGenerator.generatePhotosOnly;
DocxGenerator.generatePhotosOnly = async (photos, rtl) => {
  photosStarted.resolve(); await resumePhotos.promise;
  return generatePhotos.call(DocxGenerator, photos, rtl);
};
failSend = true;
const photosInFlight = command("/finish photos");
await photosStarted.promise;
await command("/clear");
await callback("cmd_clear");
assert.equal(batch(), photoBatch);
resumePhotos.resolve();
await photosInFlight;
assert.equal(batch(), photoBatch);
assert.equal(batch().processing, false);
DocxGenerator.generatePhotosOnly = generatePhotos;

// Clear after a failed export accepts. A new update queued during durable deletion
// cannot load old context; it starts only after the serialized delete completes.
const deleteEntered = deferred(), finishDelete = deferred();
deleteStarted = deleteEntered.resolve;
nextDeleteBarrier = finishDelete.promise;
const clear = callback("cmd_clear");
await deleteEntered.promise;
assert.equal(active(), undefined);
const storageBeforeNew = storageCalls.length;
const newUpdate = command("/batch");
await new Promise((r) => setImmediate(r));
assert.equal(storageCalls.length, storageBeforeNew);
finishDelete.resolve();
await Promise.all([clear, newUpdate]);
assert.equal(active().memorySummary, "");
assert.deepEqual(active().history, []);
assert.equal(active().referenceTemplate, undefined);
assert.notEqual(batch(), photoBatch);
assert.equal(batch().photos.length, 0);
await command("/clear");
assert.equal(active(), undefined);
console.log("Word release gates: direct-chat boundary, origin, Clear/Firestore serialization, explicit no-defects, empty and partial analysis, current-batch-only context, attachment validation/success/retry, status replay, Photos Only fallback.");
