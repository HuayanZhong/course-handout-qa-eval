// 必须最先求值：Electron utilityProcess 下使 pdfjs 走 Node 路径（CMap / 标准字体本地读取）。
import "./pdfjs-node-shim.ts";

import fs from "node:fs";
import path from "node:path";

import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { WorkerMessageHandler } from "pdfjs-dist/legacy/build/pdf.worker.mjs";

import { PAGE_INDEX_KIND_BY_FORMAT, SCHEMA_VERSION } from "@handout/contracts";
import type { ExtractedBlock, ExtractedDocument, PageRun } from "@handout/contracts";
import { codePointLength } from "@handout/deterministic";

import { isPdfHeader } from "../workspace/file-signature.ts";
import {
  PDF_PARSER_NAME,
  PDF_PARSER_VERSION,
  ParseAdapterError,
  ParseCancelledError,
  isSignalAborted,
} from "./parse-errors.ts";
import type { ParseDocumentOptions, ParseWorkerOutput } from "./parse-types.ts";

interface PdfTextItemLike {
  str?: unknown;
  transform?: unknown;
  width?: unknown;
  height?: unknown;
  fontName?: unknown;
  hasEOL?: unknown;
}

interface PositionedItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  bold: boolean;
}

interface RawLine {
  page: number;
  text: string;
  y: number;
  fontSize: number;
  bold: boolean;
}

interface RawBlock {
  kind: "heading" | "paragraph";
  lines: RawLine[];
  headingLevelHint: number | null;
  sourceHint: "style" | "font_size" | "slide_title" | "none";
}

// 使 pdfjs 在打包后的单文件 worker / 主进程内联解析路径下直接复用同包 WorkerMessageHandler，
// 避免运行时按相对路径动态 import `pdf.worker.mjs` 失败（R11）。
const globalWithPdfjsWorker = globalThis as { pdfjsWorker?: { WorkerMessageHandler: unknown } };
if (globalWithPdfjsWorker.pdfjsWorker === undefined) {
  globalWithPdfjsWorker.pdfjsWorker = { WorkerMessageHandler };
}

/**
 * pdfjs 预定义 CMap / 标准字体资源目录定位：
 * - 打包后 worker（dist/main/parse/worker-entry.mjs）：同目录 `cmaps/`、`standard_fonts/`（build.mjs 复制）；
 * - 主进程 CJS bundle（dist/main/index.js）：`parse/cmaps/`、`parse/standard_fonts/`；
 * - 源码 / vitest（src/main/parse）：apps/desktop/node_modules/pdfjs-dist/{cmaps,standard_fonts}。
 * Node 下 pdfjs 使用 `fs.readFile(url)` 读取，cMapUrl 必须是绝对文件系统路径、以 "/" 结尾（Windows 也转 "/"）。
 */
function resolvePdfResourceDir(name: "cmaps" | "standard_fonts"): string | null {
  const candidates = [
    path.resolve(__dirname, "parse", name),
    path.resolve(__dirname, name),
    path.resolve(__dirname, "../../../node_modules/pdfjs-dist", name),
    path.resolve(__dirname, "../../node_modules/pdfjs-dist", name),
    path.resolve(__dirname, "../node_modules/pdfjs-dist", name),
    path.resolve(process.cwd(), "node_modules/pdfjs-dist", name),
    path.resolve(process.cwd(), "apps/desktop/node_modules/pdfjs-dist", name),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function toPdfResourceUrl(directory: string | null): string | undefined {
  if (directory === null) {
    return undefined;
  }
  return `${directory.replaceAll("\\", "/").replace(/\/+$/, "")}/`;
}

const PDF_CMAP_URL = toPdfResourceUrl(resolvePdfResourceDir("cmaps"));
const PDF_STANDARD_FONTS_URL = toPdfResourceUrl(resolvePdfResourceDir("standard_fonts"));

const SENTENCE_END = /[。！？!?.；;]$/;
const LINE_HEIGHT_BOLD_PATTERN = /bold|black|heavy/i;

function lastCodePointChar(text: string): string | undefined {
  if (text.length === 0) {
    return undefined;
  }
  const last = text.charCodeAt(text.length - 1);
  if (last >= 0xdc00 && last <= 0xdfff && text.length >= 2) {
    const previous = text.charCodeAt(text.length - 2);
    if (previous >= 0xd800 && previous <= 0xdbff) {
      return text.slice(-2);
    }
  }
  return text.slice(-1);
}

function throwNoExtractableText(pagesWithoutText: number, totalPages: number): never {
  throw new ParseAdapterError(
    pagesWithoutText === totalPages ? "SCANNED_PDF_NO_TEXT" : "NO_EXTRACTABLE_TEXT",
    "pdf has no extractable text",
  );
}

function isCjkChar(ch: string | undefined): boolean {
  if (ch === undefined) {
    return false;
  }
  const code = ch.codePointAt(0) ?? 0;
  return (
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef) ||
    (code >= 0x20000 && code <= 0x323af)
  );
}

function toPositionedItems(items: readonly PdfTextItemLike[]): PositionedItem[] {
  const result: PositionedItem[] = [];
  for (const item of items) {
    if (typeof item.str !== "string" || item.str.length === 0) {
      continue;
    }
    const transform = Array.isArray(item.transform) ? item.transform : [];
    const x = typeof transform[4] === "number" ? transform[4] : 0;
    const y = typeof transform[5] === "number" ? transform[5] : 0;
    const scaleHeight = typeof transform[3] === "number" ? Math.abs(transform[3]) : 0;
    const height =
      typeof item.height === "number" && item.height > 0
        ? item.height
        : scaleHeight > 0
          ? scaleHeight
          : 10;
    const width =
      typeof item.width === "number" && item.width > 0
        ? item.width
        : item.str.length * height * 0.5;
    const fontName = typeof item.fontName === "string" ? item.fontName : "";
    result.push({
      str: item.str,
      x,
      y,
      width,
      height: Math.round(height * 10) / 10,
      bold: LINE_HEIGHT_BOLD_PATTERN.test(fontName),
    });
  }
  return result;
}

function groupLines(page: number, items: readonly PositionedItem[]): RawLine[] {
  const sorted = items.toSorted((left, right) => right.y - left.y || left.x - right.x);
  const lineGroups: { y: number; height: number; items: PositionedItem[] }[] = [];
  for (const item of sorted) {
    const current = lineGroups[lineGroups.length - 1];
    if (current !== undefined) {
      const tolerance = Math.max(2, Math.max(current.height, item.height) * 0.35);
      if (Math.abs(current.y - item.y) <= tolerance) {
        current.items.push(item);
        continue;
      }
    }
    lineGroups.push({ y: item.y, height: item.height, items: [item] });
  }

  const lines: RawLine[] = [];
  for (const group of lineGroups) {
    const ordered = group.items.toSorted((left, right) => left.x - right.x);
    let text = "";
    let previousRight: number | undefined;
    let maxHeight = 0;
    let bold = false;
    for (const item of ordered) {
      maxHeight = Math.max(maxHeight, item.height);
      bold = bold || item.bold;
      if (text.length > 0 && previousRight !== undefined) {
        const gap = item.x - previousRight;
        const lastChar = lastCodePointChar(text);
        const firstCodePoint = item.str.codePointAt(0);
        const firstChar =
          firstCodePoint === undefined ? undefined : String.fromCodePoint(firstCodePoint);
        if (
          gap > Math.max(item.height * 0.25, 1) &&
          !/\s$/.test(text) &&
          !/^\s/.test(item.str) &&
          !(isCjkChar(lastChar) && isCjkChar(firstChar))
        ) {
          text += " ";
        }
      }
      text += item.str;
      previousRight = item.x + item.width;
    }
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      continue;
    }
    lines.push({
      page,
      text: trimmed,
      y: group.y,
      fontSize: Math.round(maxHeight * 10) / 10,
      bold,
    });
  }
  return lines;
}

function detectBodyFontSize(lines: readonly RawLine[]): number {
  const weights = new Map<number, number>();
  for (const line of lines) {
    const key = Math.round(line.fontSize);
    const weight = codePointLength(line.text);
    weights.set(key, (weights.get(key) ?? 0) + weight);
  }
  let bestSize = 12;
  let bestWeight = -1;
  for (const [size, weight] of weights) {
    if (weight > bestWeight || (weight === bestWeight && size > bestSize)) {
      bestSize = size;
      bestWeight = weight;
    }
  }
  return bestSize;
}

function headingRanks(headingSizes: readonly number[]): Map<number, number> {
  const rounded = [...new Set(headingSizes.map((size) => Math.round(size * 10) / 10))].toSorted(
    (left, right) => right - left,
  );
  const rank = new Map<number, number>();
  rounded.forEach((size, index) => {
    rank.set(size, index === 0 ? 1 : index === 1 ? 2 : 3);
  });
  return rank;
}

function runsForLines(lines: readonly RawLine[]): PageRun[] {
  const runs: PageRun[] = [];
  let cursor = 0;
  lines.forEach((line, index) => {
    const length = codePointLength(line.text);
    const end = cursor + length;
    const previous = runs[runs.length - 1];
    if (previous !== undefined && previous.page === line.page && previous.end === cursor) {
      previous.end = end;
    } else {
      runs.push({ page: line.page, start: cursor, end });
    }
    cursor = end;
    if (index < lines.length - 1) {
      // 行间换行符归属左侧（前一行）来源页。
      const lastRun = runs[runs.length - 1];
      if (lastRun !== undefined) {
        lastRun.end = cursor + 1;
      }
      cursor += 1;
    }
  });
  return runs;
}

function classifyPdfError(error: unknown): ParseAdapterError {
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? String((error as { name?: unknown }).name)
      : "";
  if (name === "PasswordException") {
    return new ParseAdapterError("ENCRYPTED_FILE", "pdf is encrypted");
  }
  if (
    name === "InvalidPDFException" ||
    name === "MissingPDFException" ||
    name === "UnexpectedResponseException" ||
    name === "FormatError"
  ) {
    return new ParseAdapterError("CORRUPTED_FILE", "pdf is corrupted");
  }
  return new ParseAdapterError("PARSE_INTERNAL_ERROR", "pdf parser failed");
}

export async function parsePdfDocument(
  filePath: string,
  options: ParseDocumentOptions = {},
): Promise<ParseWorkerOutput> {
  let buffer: Buffer;
  try {
    buffer = await fs.promises.readFile(filePath);
  } catch {
    throw new ParseAdapterError("PARSE_INTERNAL_ERROR", "pdf source unreadable");
  }
  if (buffer.length === 0) {
    throw new ParseAdapterError("CORRUPTED_FILE", "empty pdf");
  }
  if (!isPdfHeader(buffer)) {
    throw new ParseAdapterError("CORRUPTED_FILE", "missing pdf header");
  }

  const loadingTask = getDocument({
    data: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
    ...(PDF_CMAP_URL !== undefined ? { cMapUrl: PDF_CMAP_URL, cMapPacked: true } : {}),
    ...(PDF_STANDARD_FONTS_URL !== undefined
      ? { standardFontDataUrl: PDF_STANDARD_FONTS_URL }
      : {}),
  });

  try {
    let pdfDocument: Awaited<typeof loadingTask.promise>;
    try {
      pdfDocument = await loadingTask.promise;
    } catch (error) {
      throw classifyPdfError(error);
    }
    const totalPages = pdfDocument.numPages;
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      throw new ParseAdapterError("CORRUPTED_FILE", "pdf has no pages");
    }
    const pagesLines: RawLine[][] = [];
    const pagesWithoutText: number[] = [];
    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      if (isSignalAborted(options.signal)) {
        throw new ParseCancelledError();
      }
      let lines: RawLine[];
      try {
        const page = await pdfDocument.getPage(pageNumber);
        const textContent = await page.getTextContent();
        const items = toPositionedItems(textContent.items as readonly PdfTextItemLike[]);
        lines = groupLines(pageNumber, items);
      } catch (error) {
        // 逐页提取异常（FormatError / InvalidPDFException 等）与文件级分类保持一致。
        throw classifyPdfError(error);
      }
      pagesLines.push(lines);
      if (lines.length === 0) {
        pagesWithoutText.push(pageNumber);
      }
      options.onProgress?.({ processed: pageNumber, total: totalPages });
    }

    const allLines = pagesLines.flat();
    if (allLines.length === 0) {
      throwNoExtractableText(pagesWithoutText.length, totalPages);
    }

    const bodySize = detectBodyFontSize(allLines);
    const headingThreshold = bodySize * 1.15 - 0.05;
    const headingsSizes: number[] = [];
    for (const line of allLines) {
      if (line.fontSize >= headingThreshold && codePointLength(line.text) <= 120) {
        headingsSizes.push(line.fontSize);
      }
    }
    const ranks = headingRanks(headingsSizes);

    const rawBlocks: RawBlock[] = [];
    let currentParagraph: RawLine[] = [];
    const flushParagraph = (): void => {
      if (currentParagraph.length === 0) {
        return;
      }
      rawBlocks.push({
        kind: "paragraph",
        lines: currentParagraph,
        headingLevelHint: null,
        sourceHint: "none",
      });
      currentParagraph = [];
    };

    for (const line of allLines) {
      const isHeading = line.fontSize >= headingThreshold && codePointLength(line.text) <= 120;
      if (isHeading) {
        flushParagraph();
        rawBlocks.push({
          kind: "heading",
          lines: [line],
          headingLevelHint: ranks.get(Math.round(line.fontSize * 10) / 10) ?? 1,
          sourceHint: line.bold ? "style" : "font_size",
        });
        continue;
      }
      const previous = currentParagraph[currentParagraph.length - 1];
      if (previous !== undefined && SENTENCE_END.test(previous.text)) {
        flushParagraph();
      }
      currentParagraph.push(line);
    }
    flushParagraph();

    if (rawBlocks.length === 0) {
      throwNoExtractableText(pagesWithoutText.length, totalPages);
    }

    const blocks: ExtractedBlock[] = rawBlocks.map((raw, order) => {
      const text = raw.lines.map((line) => line.text).join("\n");
      return {
        order,
        kind: raw.kind,
        text,
        pageRuns: runsForLines(raw.lines),
        ...(raw.kind === "heading" && raw.headingLevelHint !== null
          ? { headingLevelHint: raw.headingLevelHint }
          : {}),
        sourceHint: raw.sourceHint,
      };
    });

    const extractedDocument: ExtractedDocument = {
      format: "pdf",
      totalPages,
      pageIndexKind: PAGE_INDEX_KIND_BY_FORMAT.pdf,
      parserName: PDF_PARSER_NAME,
      parserVersion: PDF_PARSER_VERSION,
      blocks,
    };
    return {
      schemaVersion: SCHEMA_VERSION,
      document: extractedDocument,
      pagesWithoutText,
    };
  } finally {
    await loadingTask.destroy().catch(() => undefined);
  }
}
