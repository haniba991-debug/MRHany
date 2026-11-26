import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DocxGenerator, type DocxSpec } from "../src/generators/docx.generator";

const directory = process.argv[2];
if (!directory) throw new Error("Pass an output directory for the credential-free test fixtures");
await mkdir(directory, { recursive: true });

const cases = [
  { count: 4, rtl: true },
  { count: 5, rtl: true },
  { count: 8, rtl: false },
  { count: 4, rtl: true, stress: true },
];
const backgrounds = ["#167196", "#be6949", "#517b51", "#9966a1", "#5f512a", "#a04566", "#368285", "#775f52"];
const longNote = Array.from(("هذه ملاحظة تجريبية طويلة مرتبطة بالصورة الثالثة وتبقى قابلة للتعديل.\n"
  + "وفي هذا السطر تفاصيل إضافية للتأكد من بقاء النص الكامل في التقرير.\n").repeat(4).trim()).slice(0, 498).join("").trim();
for (const { count, rtl, stress } of cases) {
  const inspectionPhotos: NonNullable<DocxSpec["inspectionPhotos"]> = [];
  const wanted: Array<{width: number; height: number; path: string; note: string; }> = [];
  const stem = `${rtl ? "ar" : "en"}-${count}${stress ? "-stress" : ""}`;
  for (let index = 0; index < count; index++) {
    const width = [1200, 540, 970, 230][index % 4];
    const height = [660, 1200, 970, 140][index % 4];
    const png = index % 3 === 2;
    const color = backgrounds[index];
    const number = index + 1;
    const svg = Buffer.from(`<svg width="${width}" height="${height}"><rect width="100%" height="100%" rx="9" fill="${color}"/><text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" font-family="DejaVu Sans" font-size="${Math.floor(Math.min(width, height) * 0.45)}" fill="white">${number}</text></svg>`);
    const image = await (png ? sharp(svg).png() : sharp(svg).jpeg()).toBuffer();
    const imagePath = `${stem}-photo-${number}.${png ? "png" : "jpg"}`;
    await writeFile(join(directory, imagePath), image);
    const note = stress ? Array.from((`الصورة ${number}: ` + "واسعة ".repeat(70) + "\n" + "ملاحظة نهائية ".repeat(20))).slice(0, 499).join("").trim()
      : index === 1 ? "" : rtl && index === 2 ? longNote
      : rtl && index === 0 ? "ملاحظة في السطر الأول\nتفاصيل في السطر الثاني"
      : `SAMPLE${number} synthetic field note`;
    wanted.push({ width, height, path: imagePath, note });
    inspectionPhotos.push({ photoNumber: number, imageBase64: image.toString("base64"), note });
  }
  const document = await DocxGenerator.generate({
    title: rtl ? "تقرير معاينة الغرفة 901" : "Room 901 inspection report",
    subtitle: rtl ? "توثيق حالة الباب" : "Door condition evidence",
    referenceNumber: "QA901",
    executiveSummary: rtl ? "صور توضيحية لاختبار شكل التقرير." : "Synthetic evidence for layout verification.",
    sections: [],
    notes: [rtl ? "ملاحظة تقرير عامة" : "General report note"],
    inspectionPhotos,
    isRtl: rtl,
  });
  await writeFile(join(directory, `${stem}.docx`), document);
  await writeFile(join(directory, `${stem}.json`), JSON.stringify({ rtl, photos: wanted }));
}
