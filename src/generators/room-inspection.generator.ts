import {
  AlignmentType, BorderStyle, Document, HeadingLevel, ImageRun, Packer, Paragraph,
  Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType,
} from "docx";
import sharp from "sharp";
import JSZip from "jszip";

export const ROOM_REPORT_MAX_PHOTOS = 500;
export const ROOM_REPORT_MAX_BYTES = 18 * 1024 * 1024;
export const ROOM_REPORT_NOTE_LIMIT = 180;

export interface RoomInspectionSection {
  room: string;
  item: string;
}

export interface RoomInspectionPhoto {
  buffer: Buffer;
  width: number;
  height: number;
  messageId: number;
  section: RoomInspectionSection;
  note?: string;
}

const A4 = { width: 11906, height: 16838 };
const margins = { top: 567, bottom: 567, left: 567, right: 567 };
const page = { size: A4, margin: margins };
const cellWidth = 5386;
const border = { style: BorderStyle.SINGLE, size: 4, color: "9CA3AF" };
const noBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };

function plainText(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]+/gu, " ").trim();
}

function label(text: string, rtl: boolean, points: number, bold = false): TextRun {
  return new TextRun({ text: plainText(text), size: points * 2, sizeComplexScript: points * 2,
    font: "Arial", color: "000000", bold, rightToLeft: rtl });
}

function photoCell(photo: RoomInspectionPhoto, ar: boolean, placeholder: Buffer, maxHeight: number): TableCell {
  const { width, height, buffer } = photo;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    throw new Error("Invalid normalized room inspection photo");
  }
  const zoom = Math.min(295 / width, maxHeight / height);
  const image = new ImageRun({ data: placeholder, type: "jpg",
    transformation: { width: Math.max(1, Math.round(width * zoom)), height: Math.max(1, Math.round(height * zoom)) } });
  // Keep the identifier and note editable and adjacent to their evidence.
  const caption = photo.note ?? "";
  return new TableCell({
    width: { size: cellWidth, type: WidthType.DXA }, verticalAlign: VerticalAlign.TOP,
    margins: { top: 110, left: 145, bottom: 110, right: 145 },
    children: [
      new Paragraph({ alignment: AlignmentType.CENTER, bidirectional: ar,
        spacing: { before: 0, after: 45, line: 250 },
        children: [label(`${photo.section.room} | ${photo.section.item}`, ar, 11, true)] }),
      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 0, after: 50 },
        children: [image] }),
      new Paragraph({ alignment: AlignmentType.CENTER, bidirectional: ar,
        spacing: { before: 0, after: 0, line: 280 },
        ...(!caption && { indent: { left: 570, right: 570 }, border: { bottom: border } }),
        children: [label(caption, ar, 11)] }),
    ],
  });
}

export async function generateRoomInspectionWord(
  photos: readonly RoomInspectionPhoto[], title: string | undefined, ar: boolean
): Promise<Buffer> {
  if (!photos.length || photos.length > ROOM_REPORT_MAX_PHOTOS) throw new Error("Invalid inspection photo count");
  if (photos.reduce((sum, photo) => sum + photo.buffer.length, 0) > ROOM_REPORT_MAX_BYTES) {
    throw new Error("Room inspection image size limit exceeded");
  }

  const rooms = new Map<string, { label: string; items: Map<string, RoomInspectionPhoto[]> }>();
  for (const photo of [...photos].sort((a, b) => a.messageId - b.messageId)) {
    const room = plainText(photo.section.room);
    const item = plainText(photo.section.item);
    if (!room || !item) throw new Error("Inspection photo has no room or item");
    const note = plainText(photo.note ?? "");
    if ([...note].length > ROOM_REPORT_NOTE_LIMIT) throw new Error("Room inspection note exceeds limit");
    const roomKey = room.toLowerCase();
    let roomGroup = rooms.get(roomKey);
    if (!roomGroup) {
      roomGroup = { label: room, items: new Map() };
      rooms.set(roomKey, roomGroup);
    }
    const itemKey = item.toLowerCase();
    const canonical = roomGroup.items.get(itemKey);
    const entry = { ...photo, section: canonical?.[0]?.section ?? { room: roomGroup.label, item }, note };
    if (canonical) canonical.push(entry);
    else roomGroup.items.set(itemKey, [entry]);
  }
  const orderedGroups = [...rooms.values()].flatMap(room => [...room.items.values()]);
  const orderedPhotos = orderedGroups.flat();
  const placeholder = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#FFFFFF" } }).jpeg().toBuffer();
  const roomLabels = [...rooms.values()].map(room => room.label);
  const customTitle = plainText(title ?? "");
  const range = roomLabels.length > 1 ? `${roomLabels[0]} - ${roomLabels.at(-1)}` : roomLabels[0];
  const cover = customTitle || `${ar ? "تقرير ملاحظات الغرف" : "Room Inspection Report"} ${range}`;

  // Separate sections guarantee one cover and one photo grid per physical page.
  const sections: Array<{ properties: { page: typeof page }; children: Array<Paragraph | Table> }> = [{
    properties: { page },
    children: [
      new Paragraph({ heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER,
        bidirectional: ar, spacing: { before: 5200, after: 150 },
        children: [label(cover, ar, 28, true)] }),
      ...(customTitle ? [new Paragraph({ alignment: AlignmentType.CENTER, bidirectional: ar, spacing: { after: 0 },
        children: [label(`${ar ? "الغرف" : "Rooms"} ${range}`, ar, 16)] })] : []),
    ],
  }];
  for (const group of orderedGroups) {
    const { room, item } = group[0].section;
    for (let i = 0; i < group.length; i += 4) {
      const rows: TableRow[] = [];
      const pagePhotos = group.slice(i, i + 4);
      // Reserve more vertical space when the heading or one of the notes will wrap.
      const compact = [...room, ...item].length > 45 || pagePhotos.some(photo => [...(photo.note ?? "")].length > 95);
      const maxHeight = compact ? 278 : 350;
      for (const rowStart of [i, i + 2]) {
        const cells = group.slice(rowStart, Math.min(rowStart + 2, i + 4)).map(p => photoCell(p, ar, placeholder, maxHeight));
        if (!cells.length) continue;
        if (cells.length === 1) cells.push(new TableCell({
          width: { size: cellWidth, type: WidthType.DXA },
          children: [new Paragraph("")],
        }));
        rows.push(new TableRow({ children: cells, cantSplit: true }));
      }
      sections.push({ properties: { page }, children: [
        new Paragraph({ heading: HeadingLevel.HEADING_1,
          alignment: ar ? AlignmentType.RIGHT : AlignmentType.LEFT,
          bidirectional: ar, spacing: { before: 0, after: 125 }, keepNext: true,
          children: [label(`${ar ? "غرفة رقم" : "Room"} ${room} : ${item}`, ar, 17, true)] }),
        new Table({ width: { size: cellWidth * 2, type: WidthType.DXA }, columnWidths: [cellWidth, cellWidth],
          alignment: AlignmentType.CENTER, layout: TableLayoutType.FIXED, visuallyRightToLeft: ar,
          borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
          rows }),
      ] });
    }
  }

  const skeleton = await Packer.toBuffer(new Document({ title: cover, sections, styles: {
    default: { document: { paragraph: { spacing: { after: 0 } },
      run: { font: "Arial", size: 22, sizeComplexScript: 22, color: "000000" } } },
    paragraphStyles: [
      { id: "Title", name: "Title", basedOn: "Normal", quickFormat: true,
        paragraph: { border: { bottom: noBorder } } },
    ],
  } }));
  return embedRoomPhotos(skeleton, orderedPhotos);
}

async function embedRoomPhotos(skeleton: Buffer, photos: readonly RoomInspectionPhoto[]): Promise<Buffer> {
  // Pack the Word layout first with one shared placeholder. Store the already-compressed
  // images in the final DOCX rather than deflating hundreds of JPEGs on a small host.
  const archive = await JSZip.loadAsync(skeleton);
  const bodyPath = "word/document.xml";
  const relPath = "word/_rels/document.xml.rels";
  const body = await archive.file(bodyPath)?.async("string");
  const rels = await archive.file(relPath)?.async("string");
  if (!body || !rels) throw new Error("Incomplete room report template");
  const rel = rels.match(/<Relationship\b[^>]*Type="[^"]+\/image"[^>]*\/>/g);
  if (rel?.length !== 1) throw new Error("Expected exactly one room photo placeholder relationship");
  const oldId = rel[0].match(/\bId="(rId\d+)"/)?.[1];
  const oldTarget = rel[0].match(/\bTarget="(media\/[^"]+\.jpg)"/)?.[1];
  if (!oldId || !oldTarget || !archive.file(`word/${oldTarget}`)) throw new Error("Missing room photo placeholder");

  let index = 0;
  const documentXml = body.replace(new RegExp(`r:embed="${oldId}"`, "g"), () => `r:embed="rIdRoomEvidence${++index}"`);
  if (index !== photos.length) throw new Error("Room photo placement count does not match the batch");
  archive.remove(`word/${oldTarget}`);

  const imageRelationships = photos.map(({ buffer }, i) => {
    const target = `media/room-evidence-${i + 1}.jpg`;
    archive.file(`word/${target}`, buffer, { compression: "STORE" });
    return rel[0].replace(`Id="${oldId}"`, `Id="rIdRoomEvidence${i + 1}"`)
      .replace(`Target="${oldTarget}"`, `Target="${target}"`);
  });
  archive.file(bodyPath, documentXml, { compression: "DEFLATE" });
  archive.file(relPath, rels.replace(rel[0], imageRelationships.join("")), { compression: "DEFLATE" });
  // All unmodified XML entries retain the compression from docx's template where possible.
  return archive.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
