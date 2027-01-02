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

function extractSlideBlocks(slideXml: string): SlideBlock[] {
  const blocks: SlideBlock[] = [];
  // 遍历所有文本容器：形状（p:sp）与表格 / 图表（p:graphicFrame）。
  const containers =
    slideXml.match(/<p:(?:sp|graphicFrame)\b[\s\S]*?<\/p:(?:sp|graphicFrame)>/g) ?? [];
  for (const shape of containers) {
    const placeholder = /<p:ph\b[^>]*\btype="([^"]+)"/.exec(shape);
    const isTitle = placeholder?.[1] === "title" || placeholder?.[1] === "ctrTitle";
    let titleUsed = false;
    const paragraphs = shape.match(/<a:p\b[\s\S]*?<\/a:p>/g) ?? [];
    for (const paragraph of paragraphs) {
      const parts = [...paragraph.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)].map((match) =>
        decodeXmlEntities(match[1] ?? ""),
      );
      const text = parts.join("").trim();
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
  if (isSignalAborted(options.signal)) {
    throw new ParseCancelledError();
  }

  let slideEntries: { page: number; xml: string }[];
  try {
    const entries = readZipEntries(buffer, (name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
    slideEntries = [...entries.entries()]
      .flatMap(([name, content]) => {
        const match = /^ppt\/slides\/slide(\d+)\.xml$/.exec(name);
        return match?.[1] === undefined
          ? []
          : [{ page: Number(match[1]), xml: content.toString("utf8") }];
      })
      .toSorted((left, right) => left.page - right.page);
  } catch {
    throw new ParseAdapterError("CORRUPTED_FILE", "pptx package is corrupted");
  }
  if (slideEntries.length === 0) {
    throw new ParseAdapterError("CORRUPTED_FILE", "pptx has no slides");
  }

  const totalPages = Math.max(...slideEntries.map((entry) => entry.page));
  const blocks: ExtractedBlock[] = [];
  for (let index = 0; index < slideEntries.length; index += 1) {
    if (isSignalAborted(options.signal)) {
      throw new ParseCancelledError();
    }
    const slide = slideEntries[index];
    if (slide === undefined) {
      continue;
    }
    for (const block of extractSlideBlocks(slide.xml)) {
      blocks.push({
        order: blocks.length,
        kind: block.kind,
        text: block.text,
        pageRuns: [{ page: slide.page, start: 0, end: codePointLength(block.text) }],
        ...(block.kind === "heading" ? { headingLevelHint: 1 } : {}),
        sourceHint: block.sourceHint,
      });
    }
    options.onProgress?.({ processed: index + 1, total: slideEntries.length });
  }

  if (blocks.length === 0) {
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
  }

  const document: ExtractedDocument = {
    format: "pptx",
    totalPages,
    pageIndexKind: PAGE_INDEX_KIND_BY_FORMAT.pptx,
    parserName: PPTX_PARSER_NAME,
    parserVersion: PPTX_PARSER_VERSION,
    blocks,
  };
  return { schemaVersion: SCHEMA_VERSION, document, pagesWithoutText: [] };
}
