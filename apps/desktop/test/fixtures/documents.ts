import zlib from "node:zlib";

/** 合成讲义 fixtures 生成器（PDF / DOCX / PPTX / 异常样本），仅用于测试与可复现验证。 */

export interface PdfLine {
  size: number;
  text: string;
}

function escapePdfText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

export interface PdfBuildOptions {
  /** 写入 `/Encrypt` 引用（标准安全处理器占位），用于缺失密码的加密 PDF 样本。 */
  encrypted?: boolean;
}

export function buildPdf(pages: PdfLine[][], options: PdfBuildOptions = {}): Buffer {
  const objects: string[] = [];
  const add = (body: string): number => {
    objects.push(body);
    return objects.length;
  };
  const catalogId = add("");
  const pagesId = add("");
  const fontId = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const encryptId = options.encrypted
    ? add(`<< /Filter /Standard /V 1 /R 2 /O <${"00".repeat(32)}> /U <${"00".repeat(32)}> /P -4 >>`)
    : null;

  const pageIds: number[] = [];
  for (const lines of pages) {
    let content = "";
    if (lines.length > 0) {
      let y = 720;
      for (const line of lines) {
        content += `BT /F1 ${String(line.size)} Tf 72 ${String(y)} Td (${escapePdfText(line.text)}) Tj ET\n`;
        y -= Math.max(24, line.size + 10);
      }
    }
    const contentId = add(
      `<< /Length ${String(Buffer.byteLength(content, "latin1"))} >>\nstream\n${content}endstream`,
    );
    const pageId = add(
      `<< /Type /Page /Parent ${String(pagesId)} 0 R /MediaBox [0 0 612 792] /Contents ${String(contentId)} 0 R /Resources << /Font << /F1 ${String(fontId)} 0 R >> >> >>`,
    );
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${String(pagesId)} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds
    .map((id) => `${String(id)} 0 R`)
    .join(" ")}] /Count ${String(pageIds.length)} >>`;

  const encryptEntry = encryptId === null ? "" : ` /Encrypt ${String(encryptId)} 0 R`;
  return assemblePdf(objects, catalogId, encryptEntry);
}

function assemblePdf(objects: readonly string[], rootId: number, trailerExtra = ""): Buffer {
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${String(index + 1)} 0 obj\n${objects[index] ?? ""}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${String(objects.length + 1)} /Root ${String(rootId)} 0 R${trailerExtra} >>\nstartxref\n${String(xrefOffset)}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

/**
 * 引用预定义 CMap（`UniGB-UCS2-H` / Adobe-GB1）且不嵌入字体的中文 PDF 样本：
 * 文本为 UTF-16BE hex 字符串，解析需要 pdfjs 的 `cMapUrl` + `cmaps/*.bcmap`（GBK-EUC-H / UniGB-UCS2-H 等）。
 */
export function buildCmapPdf(lines: readonly string[]): Buffer {
  const content =
    lines.length === 0
      ? ""
      : lines
          .map((line, index) => {
            const hex = Buffer.from(line, "utf16le").swap16().toString("hex").toUpperCase();
            return `BT /F1 12 Tf 72 ${String(720 - index * 24)} Td <${hex}> Tj ET`;
          })
          .join("\n") + "\n";
  const objects: string[] = [];
  const add = (body: string): number => {
    objects.push(body);
    return objects.length;
  };
  const catalogId = add("");
  const pagesId = add("");
  const descriptorId = add(
    "<< /Type /FontDescriptor /FontName /STSong-Light /Flags 4 /FontBBox [-25 -254 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 80 >>",
  );
  const cidFontId = add(
    `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /FontDescriptor ${String(descriptorId)} 0 R /DW 1000 >>`,
  );
  const type0FontId = add(
    `<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [${String(cidFontId)} 0 R] >>`,
  );
  const contentId = add(
    `<< /Length ${String(Buffer.byteLength(content, "latin1"))} >>\nstream\n${content}endstream`,
  );
  const pageId = add(
    `<< /Type /Page /Parent ${String(pagesId)} 0 R /MediaBox [0 0 612 792] /Contents ${String(contentId)} 0 R /Resources << /Font << /F1 ${String(type0FontId)} 0 R >> >> >>`,
  );
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${String(pagesId)} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${String(pageId)} 0 R] /Count 1 >>`;
  return assemblePdf(objects, catalogId);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZip(entries: ReadonlyArray<readonly [string, string | Buffer]>): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, rawContent] of entries) {
    const nameBuffer = Buffer.from(name, "utf8");
    const data = typeof rawContent === "string" ? Buffer.from(rawContent, "utf8") : rawContent;
    const deflated = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(deflated.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuffer, deflated);

    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(0, 8);
    directory.writeUInt16LE(8, 10);
    directory.writeUInt16LE(0, 12);
    directory.writeUInt16LE(0, 14);
    directory.writeUInt32LE(crc, 16);
    directory.writeUInt32LE(deflated.length, 20);
    directory.writeUInt32LE(data.length, 24);
    directory.writeUInt16LE(nameBuffer.length, 28);
    directory.writeUInt16LE(0, 30);
    directory.writeUInt16LE(0, 32);
    directory.writeUInt16LE(0, 34);
    directory.writeUInt16LE(0, 36);
    directory.writeUInt32LE(0, 38);
    directory.writeUInt32LE(offset, 42);
    central.push(directory, nameBuffer);
    offset += local.length + nameBuffer.length + deflated.length;
  }
  const centralSize = central.reduce((sum, buffer) => sum + buffer.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, ...central, eocd]);
}

export function xmlEscape(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface DocxBlockSpec {
  kind: "heading" | "paragraph";
  level?: number;
  text: string;
}

export function buildDocx(blocks: readonly DocxBlockSpec[]): Buffer {
  const body = blocks
    .map((block) => {
      if (block.kind === "heading") {
        const level = Math.min(6, Math.max(1, block.level ?? 1));
        return `<w:p><w:pPr><w:pStyle w:val="Heading${String(level)}"/></w:pPr><w:r><w:t xml:space="preserve">${xmlEscape(block.text)}</w:t></w:r></w:p>`;
      }
      return `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(block.text)}</w:t></w:r></w:p>`;
    })
    .join("");
  return buildZip([
    [
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    ],
    [
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    ],
    [
      "word/document.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
    ],
  ]);
}

export interface PptxSlideSpec {
  title?: string;
  paragraphs: string[];
  /** 表格行（`p:graphicFrame` / `a:tbl`），用于验证非形状文本容器提取。 */
  tables?: string[][];
  /** 原始 `<a:p>` XML（用于验证 `<a:br>` / `<a:tab>` 等富文本段落）。 */
  rawParagraphs?: string[];
  /** 物理文件名编号（`ppt/slides/slide<fileNumber>.xml`）；缺省按数组下标 +1。 */
  fileNumber?: number;
}

export interface PptxBuildOptions {
  /** 演示顺序（`p:sldIdLst`）：按 `fileNumber` 列出；缺省按数组顺序。 */
  order?: readonly number[];
}

function pptxRunParagraph(text: string): string {
  return `<a:p><a:r><a:t>${xmlEscape(text)}</a:t></a:r></a:p>`;
}

export function buildPptx(
  slides: readonly PptxSlideSpec[],
  options: PptxBuildOptions = {},
): Buffer {
  const fileNumbers = slides.map((slide, index) => slide.fileNumber ?? index + 1);
  const slideXml = slides.map((slide, index) => {
    const titleShape =
      slide.title === undefined
        ? ""
        : `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody>${pptxRunParagraph(slide.title)}</p:txBody></p:sp>`;
    const bodyParagraphs = [
      ...slide.paragraphs.map(pptxRunParagraph),
      ...(slide.rawParagraphs ?? []),
    ];
    const bodyShape =
      bodyParagraphs.length === 0
        ? ""
        : `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:txBody>${bodyParagraphs.join("")}</p:txBody></p:sp>`;
    const tableShape =
      slide.tables === undefined || slide.tables.length === 0
        ? ""
        : `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl>${slide.tables
            .map(
              (row) =>
                `<a:tr>${row
                  .map(
                    (cell) =>
                      `<a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>${xmlEscape(cell)}</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`,
                  )
                  .join("")}</a:tr>`,
            )
            .join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    return {
      name: `ppt/slides/slide${String(fileNumbers[index] ?? index + 1)}.xml`,
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${titleShape}${bodyShape}${tableShape}</p:spTree></p:cSld></p:sld>`,
    };
  });

  const order = options.order ?? fileNumbers;
  const relIdByFileNumber = new Map<number, string>();
  fileNumbers.forEach((fileNumber, index) => {
    relIdByFileNumber.set(fileNumber, `rId${String(index + 1)}`);
  });
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>${fileNumbers
    .map(
      (fileNumber) =>
        `<Override PartName="/ppt/slides/slide${String(fileNumber)}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    )
    .join("")}</Types>`;
  const presentation = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst>${order
    .map(
      (fileNumber, index) =>
        `<p:sldId id="${String(256 + index)}" r:id="${relIdByFileNumber.get(fileNumber) ?? ""}"/>`,
    )
    .join("")}</p:sldIdLst></p:presentation>`;
  const presentationRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${fileNumbers
    .map(
      (fileNumber, index) =>
        `<Relationship Id="rId${String(index + 1)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${String(fileNumber)}.xml"/>`,
    )
    .join("")}</Relationships>`;

  return buildZip([
    ["[Content_Types].xml", contentTypes],
    [
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`,
    ],
    ["ppt/presentation.xml", presentation],
    ["ppt/_rels/presentation.xml.rels", presentationRels],
    ...slideXml.map((slide) => [slide.name, slide.content] as const),
  ]);
}

/** 加密 OOXML 的 OLE 容器样本（含 UTF-16LE 流名标记）。 */
export function buildEncryptedOle(marker = "EncryptedPackage"): Buffer {
  const header = Buffer.alloc(512);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(header, 0);
  const utf16 = Buffer.from(marker, "utf16le");
  return Buffer.concat([header, utf16, Buffer.alloc(64)]);
}

export function buildCorruptedPdf(): Buffer {
  return Buffer.from("%PDF-1.4\nthis is not a valid pdf body\n", "latin1");
}

export function buildCorruptedZip(prefix = "PK"): Buffer {
  const zipHeader = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
  return Buffer.concat([zipHeader, Buffer.from(`${prefix} corrupted archive body`, "utf8")]);
}
