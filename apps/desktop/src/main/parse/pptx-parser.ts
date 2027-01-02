import fs from "node:fs";

import { parseOfficeAsync } from "officeparser";

import { PAGE_INDEX_KIND_BY_FORMAT, SCHEMA_VERSION } from "@handout/contracts";
import type { ExtractedBlock, ExtractedDocument } from "@handout/contracts";
import { codePointLength } from "@handout/deterministic";

import { hasOleEncryptionMarker, isOleHeader, isZipHeader } from "../workspace/file-signature.ts";
import {
  PPTX_PARSER_NAME,
  PPTX_PARSER_VERSION,
  ParseAdapterError,
  ParseCancelledError,
  isSignalAborted,
} from "./parse-errors.ts";
import type { ParseDocumentOptions, ParseWorkerOutput } from "./parse-types.ts";
import { decodeXmlEntities } from "./xml-entities.ts";
import { readZipEntries } from "./zip-reader.ts";

interface SlideBlock {
  kind: "heading" | "paragraph";
  text: string;
  sourceHint: "slide_title" | "none";
}

interface SlideSource {
  page: number;
  xml: string;
}

function extractParagraphText(paragraph: string): string {
  let text = "";
  const tokenPattern = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/?>|<a:tab\b[^>]*\/?>/g;
  for (const match of paragraph.matchAll(tokenPattern)) {
    if (match[1] !== undefined) {
      text += decodeXmlEntities(match[1]);
    } else if (match[0].startsWith("<a:br")) {
      text += "\n";
    } else {
      text += "\t";
    }
  }
  return text.trim();
}

function extractSlideBlocks(slideXml: string): SlideBlock[] {
  const blocks: SlideBlock[] = [];
  // `<mc:Fallback>` 与 `<mc:Choice>` 是同一内容的兼容副本，忽略 Fallback 避免重复提取文本。
  const slideContent = slideXml.replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, "");
  // 遍历所有文本容器：形状（p:sp）与表格 / 图表（p:graphicFrame）。
  const containers =
    slideContent.match(/<p:(?:sp|graphicFrame)\b[\s\S]*?<\/p:(?:sp|graphicFrame)>/g) ?? [];
  for (const shape of containers) {
    const placeholder = /<p:ph\b[^>]*\btype="([^"]+)"/.exec(shape);
    const isTitle = placeholder?.[1] === "title" || placeholder?.[1] === "ctrTitle";
    let titleUsed = false;
    const paragraphs = shape.match(/<a:p\b[\s\S]*?<\/a:p>/g) ?? [];
    for (const paragraph of paragraphs) {
      const text = extractParagraphText(paragraph);
      if (text.length === 0) {
        continue;
      }
      if (isTitle && !titleUsed) {
        blocks.push({ kind: "heading", text, sourceHint: "slide_title" });
        titleUsed = true;
      } else {
        blocks.push({ kind: "paragraph", text, sourceHint: "none" });
      }
    }
  }
  return blocks;
}

function mapOfficeParserError(error: unknown): ParseAdapterError {
  const message =
    typeof error === "object" && error !== null && "message" in error
      ? String((error as { message?: unknown }).message)
      : "";
  if (/encrypt|password/i.test(message)) {
    return new ParseAdapterError("ENCRYPTED_FILE", "pptx is encrypted");
  }
  return new ParseAdapterError("CORRUPTED_FILE", "pptx is corrupted");
}

function normalizeSlideTarget(target: string): string {
  const cleaned = target.replaceAll("\\", "/");
  if (cleaned.startsWith("/")) {
    return cleaned.replace(/^\/+/, "");
  }
  const segments = ["ppt", ...cleaned.split("/")];
  const resolved: string[] = [];
  for (const segment of segments) {
    if (segment === "" || segment === ".") {
      continue;
    }
    if (segment === "..") {
      resolved.pop();
      continue;
    }
    resolved.push(segment);
  }
  return resolved.join("/");
}

/**
 * 按 OOXML 演示顺序读取幻灯片部件名：`ppt/presentation.xml` 的 `p:sldIdLst` 经
 * `ppt/_rels/presentation.xml.rels` 映射到 `slides/slideN.xml`；文件名编号不随重排变化。
 */
function presentationSlideTargets(entries: ReadonlyMap<string, Buffer>): string[] {
  const presentation = entries.get("ppt/presentation.xml")?.toString("utf8");
  const rels = entries.get("ppt/_rels/presentation.xml.rels")?.toString("utf8");
  if (presentation === undefined || rels === undefined) {
    return [];
  }
  const targetById = new Map<string, string>();
  for (const match of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const tag = match[0];
    const id = /\bId="([^"]*)"/.exec(tag)?.[1];
    const target = /\bTarget="([^"]*)"/.exec(tag)?.[1];
    if (id !== undefined && target !== undefined) {
      targetById.set(decodeXmlEntities(id), decodeXmlEntities(target));
    }
  }
  const slideIdList = /<p:sldIdLst\b[^>]*>([\s\S]*?)<\/p:sldIdLst>/.exec(presentation)?.[1] ?? "";
  const targets: string[] = [];
  const seen = new Set<string>();
  for (const match of slideIdList.matchAll(/<p:sldId\b[^>]*>/g)) {
    const relId = /\b[a-zA-Z0-9_]+:id="([^"]*)"/.exec(match[0])?.[1];
    if (relId === undefined) {
      continue;
    }
    const target = targetById.get(decodeXmlEntities(relId));
    if (target === undefined) {
      continue;
    }
    const normalized = normalizeSlideTarget(target);
    if (entries.has(normalized) && !seen.has(normalized)) {
      seen.add(normalized);
      targets.push(normalized);
    }
  }
  return targets;
}

function slideEntriesFromZip(buffer: Buffer): SlideSource[] {
  const entries = readZipEntries(
    buffer,
    (name) =>
      /^ppt\/slides\/slide\d+\.xml$/.test(name) ||
      name === "ppt/presentation.xml" ||
      name === "ppt/_rels/presentation.xml.rels",
  );
  let names = presentationSlideTargets(entries);
  if (names.length === 0) {
    // 兼容缺少 presentation.xml / sldIdLst 的最小包：退回按文件名编号排序。
    names = [...entries.keys()]
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .toSorted((left, right) => {
        const leftNumber = Number(/slide(\d+)\.xml$/.exec(left)?.[1] ?? 0);
        const rightNumber = Number(/slide(\d+)\.xml$/.exec(right)?.[1] ?? 0);
        return leftNumber - rightNumber;
      });
  }
  return names.flatMap((name, index) => {
    const content = entries.get(name);
    return content === undefined ? [] : [{ page: index + 1, xml: content.toString("utf8") }];
  });
}

export async function parsePptxDocument(
  filePath: string,
  options: ParseDocumentOptions = {},
): Promise<ParseWorkerOutput> {
  if (isSignalAborted(options.signal)) {
    throw new ParseCancelledError();
  }
  let buffer: Buffer;
  try {
    buffer = await fs.promises.readFile(filePath);
  } catch {
    throw new ParseAdapterError("PARSE_INTERNAL_ERROR", "pptx source unreadable");
  }
  if (buffer.length === 0) {
    throw new ParseAdapterError("CORRUPTED_FILE", "empty pptx");
  }
  if (isOleHeader(buffer)) {
    if (hasOleEncryptionMarker(buffer)) {
      throw new ParseAdapterError("ENCRYPTED_FILE", "pptx is encrypted");
    }
    throw new ParseAdapterError("CORRUPTED_FILE", "ole container is not a supported pptx");
  }
  if (!isZipHeader(buffer)) {
    throw new ParseAdapterError("CORRUPTED_FILE", "missing zip header");
  }

  let slideEntries: SlideSource[];
  try {
    slideEntries = slideEntriesFromZip(buffer);
  } catch {
    throw new ParseAdapterError("CORRUPTED_FILE", "pptx package is corrupted");
  }
  if (slideEntries.length === 0) {
    throw new ParseAdapterError("CORRUPTED_FILE", "pptx has no slides");
  }

  const totalPages = slideEntries.length;
  const blocks: ExtractedBlock[] = [];
  const pagesWithoutText: number[] = [];
  for (let index = 0; index < slideEntries.length; index += 1) {
    if (isSignalAborted(options.signal)) {
      throw new ParseCancelledError();
    }
    const slide = slideEntries[index];
    if (slide === undefined) {
      continue;
    }
    const slideBlocks = extractSlideBlocks(slide.xml);
    if (slideBlocks.length === 0) {
      pagesWithoutText.push(slide.page);
    }
    for (const block of slideBlocks) {
      blocks.push({
        order: blocks.length,
        kind: block.kind,
        text: block.text,
        pageRuns: [{ page: slide.page, start: 0, end: codePointLength(block.text) }],
        ...(block.kind === "heading" ? { headingLevelHint: 1 } : {}),
        sourceHint: block.sourceHint,
      });
    }
    options.onProgress?.({ processed: index + 1, total: totalPages });
  }

  if (blocks.length === 0) {
    // 主提取路径（演示顺序 slide XML）无文本块时才调用 officeparser 兜底；
    // 兜底输出不含页码信息，文本统一归入第 1 页（pageIndexKind 仍为 pptx_slide）。
    let officeText: string;
    try {
      officeText = await parseOfficeAsync(buffer, {
        ignoreNotes: true,
        newlineDelimiter: "\n",
        outputErrorToConsole: false,
      });
    } catch (error) {
      throw mapOfficeParserError(error);
    }
    const fallbackLines = officeText
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (fallbackLines.length === 0) {
      throw new ParseAdapterError("NO_EXTRACTABLE_TEXT", "pptx has no extractable text");
    }
    for (const line of fallbackLines) {
      blocks.push({
        order: blocks.length,
        kind: "paragraph",
        text: line,
        pageRuns: [{ page: 1, start: 0, end: codePointLength(line) }],
        sourceHint: "none",
      });
    }
    // 兜底文本无法按幻灯片归属，页级缺失信息不再可靠。
    pagesWithoutText.length = 0;
  }

  const document: ExtractedDocument = {
    format: "pptx",
    totalPages,
    pageIndexKind: PAGE_INDEX_KIND_BY_FORMAT.pptx,
    parserName: PPTX_PARSER_NAME,
    parserVersion: PPTX_PARSER_VERSION,
    blocks,
  };
  return {
    schemaVersion: SCHEMA_VERSION,
    document,
    pagesWithoutText: pagesWithoutText.toSorted((left, right) => left - right),
  };
}
