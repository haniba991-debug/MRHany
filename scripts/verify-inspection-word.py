"""Check DOCX content and physical PDF page layout for inspection-word-fixtures.ts.

Run with PyMuPDF after using LibreOffice to render the fixtures to PDF.
Arguments: fixture directory, PDF directory.
"""
from pathlib import Path
import json
import sys
import xml.etree.ElementTree as ET
import zipfile

import fitz

fixtures, renders = map(Path, sys.argv[1:3])
ns = {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
}
cases = {"ar-4": [0, 4, 0], "ar-5": [0, 4, 1, 0], "en-8": [0, 4, 4], "ar-4-stress": [0, 4, 0]}

def runs_text(paragraph):
    return "".join(
        node.text or "" if node.tag == "{" + ns["w"] + "}t" else "\n"
        for node in paragraph.iter()
        if node.tag in {"{" + ns["w"] + "}" + name for name in ("t", "br")}
    )

for stem, counts in cases.items():
    spec = json.loads((fixtures / f"{stem}.json").read_text())
    rtl = spec["rtl"]
    stress = stem.endswith("-stress")
    photos = spec["photos"]
    with zipfile.ZipFile(fixtures / f"{stem}.docx") as docx:
        root = ET.fromstring(docx.read("word/document.xml"))
        rels = ET.fromstring(docx.read("word/_rels/document.xml.rels"))
        target = {rel.attrib["Id"]: rel.attrib["Target"] for rel in rels}
        assert root.find(".//w:documentProtection", ns) is None
        body = root.find("w:body", ns)
        photo_tables = [t for t in body.findall("w:tbl", ns) if t.find(".//a:blip", ns) is not None]
        index = 0
        expected_label = "الملاحظة" if rtl else "Note"
        for t in photo_tables:
            bidi = t.find("w:tblPr/w:bidiVisual", ns)
            bidi_val = bidi.attrib.get("{" + ns["w"] + "}val", "true") if bidi is not None else "false"
            assert (bidi_val not in ("false", "0", "off")) == rtl
            for row in t.findall("w:tr", ns):
                assert row.find("w:trPr/w:cantSplit", ns) is not None
                for cell in row.findall("w:tc", ns):
                    blip = cell.find(".//a:blip", ns)
                    if blip is None:
                        assert expected_label not in "".join(cell.itertext())
                        continue
                    index += 1
                    fixture = photos[index - 1]
                    rel = blip.attrib["{" + ns["r"] + "}embed"]
                    assert docx.read("word/" + target[rel]) == (fixtures / fixture["path"]).read_bytes()
                    extent = cell.find(".//wp:extent", ns)
                    display_w, display_h = (int(extent.attrib[d]) / 9525 for d in ("cx", "cy"))
                    scale = min(1, 255 / fixture["width"], 195 / fixture["height"])
                    assert abs(display_w - fixture["width"] * scale) <= 0.5
                    assert abs(display_h - fixture["height"] * scale) <= 0.5
                    ps = cell.findall("w:p", ns)
                    assert ps[0].find(".//a:blip", ns) is not None
                    note = runs_text(ps[1])
                    assert note.startswith(f"{expected_label} (" + (f"صورة رقم {index}" if rtl else f"Photo {index}") + "): ")
                    if not fixture["note"]:
                        assert note.endswith("____________________")
                    elif stress or (rtl and index == 3):
                        assert "ملحق الملاحظات" in note
                    else:
                        assert note.endswith(fixture["note"])
        assert index == len(photos)
        assert len(photo_tables) == (len(photos) + 3) // 4
        top_paragraphs = [runs_text(p) for p in body.findall("w:p", ns)]
        if rtl:
            for n in (range(1, 5) if stress else (3,)):
                assert f"صورة رقم {n}: {photos[n - 1]['note']}" in top_paragraphs
        sequence = [runs_text(p) for p in body]
        # Existing high-level order is not displaced: evidence, then general notes, then sign-off.
        gallery = "الصور التوثيقية للملاحظات" if rtl else "Photo Evidence"
        general = "الملاحظات الفنية والتوصيات" if rtl else "Technical Notes & Recommendations"
        signoff = "التوقيعات والاعتماد الرسمي:" if rtl else "Official Signatures & Sign-Off:"
        assert sequence.index(gallery) < sequence.index(general) < sequence.index(signoff)
    with fitz.open(renders / f"{stem}.pdf") as pdf:
        pages = [page.get_image_info() for page in pdf]
        assert [len(images) for images in pages] == counts, stem
        for page, images in zip(pdf, pages):
            for index, info in enumerate(images):
                left, top, right, bottom = info["bbox"]
                on_right = (left + right) / 2 > page.rect.width / 2
                assert on_right == (index % 2 == 0 if rtl else index % 2 == 1)
                if index % 2 == 1:
                    assert abs(top - images[index - 1]["bbox"][1]) < 1
                if index >= 2:
                    assert top > max(images[0]["bbox"][3], images[1]["bbox"][3])
                # The immediately following text starts below the image, in the same cell.
                cell = fitz.Rect(page.rect.width / 2 if on_right else 0, bottom,
                                 page.rect.width if on_right else page.rect.width / 2, bottom + 32)
                label = "المالحظة" if rtl else expected_label
                assert label in page.get_text(clip=cell), (stem, page.number, index)
    print(f"{stem}: {counts} photos per page; bytes, ratios, note text/position, order verified")

for stem, expected, rtl in (
    ("photos-ar-4", [4], True),
    ("photos-en-5", [4, 1], False),
    ("photos-repeated-5", [4, 1], True),
):
    path = fixtures / f"{stem}.docx"
    if not path.exists():
        continue
    with zipfile.ZipFile(path) as docx:
        assert not any(name.startswith(("word/header", "word/footer")) for name in docx.namelist())
        assert b"documentProtection" not in docx.read("word/settings.xml")
        root = ET.fromstring(docx.read("word/document.xml"))
        assert not any((node.text or "").strip() for node in root.findall(".//w:t", ns))
        photo_count = 0
        for c in root.findall(".//w:tc", ns):
            if c.find(".//a:blip", ns) is None:
                continue
            p = c.findall("w:p", ns)
            assert len(p) == 2 and p[0].find(".//a:blip", ns) is not None
            assert p[1].find("w:pPr/w:pBdr/w:bottom", ns) is not None
            assert not runs_text(p[1]).strip()
            photo_count += 1
        assert photo_count == sum(expected)
    with fitz.open(renders / f"{stem}.pdf") as pdf:
        assert [len(page.get_image_info()) for page in pdf] == expected, stem
        for page in pdf:
            assert not page.get_text().strip(), stem
            for i, img in enumerate(page.get_image_info()):
                left, top, right, bottom = img["bbox"]
                center_x = (left + right) / 2
                assert (center_x > page.rect.width / 2) == (i % 2 == 0 if rtl else i % 2 == 1)
                assert any(
                    bottom < d["rect"].y0 < bottom + 30
                    and 60 < d["rect"].width < 180
                    and d["rect"].height < 2
                    and abs((d["rect"].x0 + d["rect"].x1) / 2 - center_x) < 3
                    for d in page.get_drawings()
                ), (stem, page.number, i)
    print(f"{stem}: {expected} photos per physical page, editable bare lines, no visible text or header/footer")
