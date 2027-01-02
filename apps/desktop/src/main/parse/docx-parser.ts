import fs from "node:fs";

import mammoth from "mammoth";

import { PAGE_INDEX_KIND_BY_FORMAT, SCHEMA_VERSION } from "@handout/contracts";
import type { ExtractedDocument } from "@handout/contracts";

import { hasOleEncryptionMarker, isOleHeader, isZipHeader } from "../workspace/file-signature.ts";
import { paginateDocxBlocks } from "./docx-pagination.ts";
import type { DocxRawBlock } from "./docx-pagination.ts";
import {
  DOCX_PARSER_NAME,
  DOCX_PARSER_VERSION,
  ParseAdapterError,
  ParseCancelledError,
  isSignalAborted,
} from "./parse-errors.ts";
import type { ParseDocumentOptions, ParseWorkerOutput } from "./parse-types.ts";
import { decodeXmlEntities } from "./xml-entities.ts";

/**
 * 确定性 HTML → 提取块映射（mammoth `convertToHtml` 输出）：
 * `h1..h6` → 标题块（`headingLevelHint` 1..6）；`p` / `li` → 段落块；`<br>` → 块内换行；
 * 表格单元格内的文本按出现顺序成为段落块。
 */
export function parseMammothHtml(html: string): DocxRawBlock[] {
  const blocks: DocxRawBlock[] = [];
  interface CurrentBlock {
    kind: "heading" | "paragraph";
    level: number | null;
    parts: string[];
  }
  let current: CurrentBlock | null = null;

  const flush = (): void => {
    if (current === null) {
      return;
    }
    const text = current.parts
      .join("")
      .replace(/\u00a0/g, " ")
      .trim();
    if (text.length > 0) {
      blocks.push({
        kind: current.kind,
        text,
        headingLevelHint: current.kind === "heading" ? current.level : null,
        sourceHint: current.kind === "heading" ? "style" : "none",
      });
    }
    current = null;
  };

  const openBlock = (kind: "heading" | "paragraph", level: number | null): void => {
    if (current !== null) {
      flush();
    }
    current = { kind, level, parts: [] };
  };

  const appendText = (text: string): void => {
    if (current === null) {
      openBlock("paragraph", null);
    }
    const active: CurrentBlock | null = current;
    active?.parts.push(text);
  };

  const tokens = html.match(/<[^>]*>|[^<]+/g) ?? [];
  for (const token of tokens) {
    if (token.startsWith("<")) {
      const tagMatch = /^<\/?\s*([a-zA-Z0-9]+)/.exec(token);
      if (tagMatch === null) {
        continue;
      }
      const isClosing = token.startsWith("</");
      const tag = (tagMatch[1] ?? "").toLowerCase();
      if (/^h[1-6]$/.test(tag)) {
        if (isClosing) {
          flush();
        } else {
          openBlock("heading", Number(tag.slice(1)));
        }
        continue;
      }
      if (tag === "p" || tag === "li") {
        if (isClosing) {
          flush();
        } else {
          openBlock("paragraph", null);
        }
        continue;
      }
      if (tag === "br") {
        appendText("\n");
        continue;
      }
      if (tag === "td" || tag === "th" || tag === "tr" || tag === "table") {
        flush();
        continue;
      }
      continue;
    }
    const decoded = decodeXmlEntities(token);
    if (decoded.trim().length === 0) {
      if (current === null) {
        continue;
      }
      appendText(decoded);
      continue;
    }
    appendText(decoded);
  }
  flush();
  return blocks;
}

export async function parseDocxDocument(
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
    throw new ParseAdapterError("PARSE_INTERNAL_ERROR", "docx source unreadable");
  }
  if (buffer.length === 0) {
    throw new ParseAdapterError("CORRUPTED_FILE", "empty docx");
  }
  if (isOleHeader(buffer)) {
    if (hasOleEncryptionMarker(buffer)) {
      throw new ParseAdapterError("ENCRYPTED_FILE", "docx is encrypted");
    }
    throw new ParseAdapterError("CORRUPTED_FILE", "ole container is not a supported docx");
  }
  if (!isZipHeader(buffer)) {
    throw new ParseAdapterError("CORRUPTED_FILE", "missing zip header");
  }

  let html: string;
  try {
    const result = await mammoth.convertToHtml({ buffer });
    html = result.value;
  } catch (error) {
    const message =
      typeof error === "object" && error !== null && "message" in error
        ? String((error as { message?: unknown }).message)
        : "";
    if (/encrypt|password/i.test(message)) {
      throw new ParseAdapterError("ENCRYPTED_FILE", "docx is encrypted");
    }
    throw new ParseAdapterError("CORRUPTED_FILE", "docx is corrupted");
  }
  if (isSignalAborted(options.signal)) {
    throw new ParseCancelledError();
  }

  const rawBlocks = parseMammothHtml(html);
  if (rawBlocks.length === 0) {
    throw new ParseAdapterError("NO_EXTRACTABLE_TEXT", "docx has no extractable text");
  }
  const totalRaw = rawBlocks.length;
  for (let index = 0; index < totalRaw; index += 1) {
    if (isSignalAborted(options.signal)) {
      throw new ParseCancelledError();
    }
    if (index % 50 === 0) {
      options.onProgress?.({ processed: index, total: totalRaw });
    }
  }
  const { blocks, totalPages } = paginateDocxBlocks(rawBlocks);
  options.onProgress?.({ processed: totalRaw, total: totalRaw });

  const document: ExtractedDocument = {
    format: "docx",
    totalPages,
    pageIndexKind: PAGE_INDEX_KIND_BY_FORMAT.docx,
    parserName: DOCX_PARSER_NAME,
    parserVersion: DOCX_PARSER_VERSION,
    blocks,
  };
  return { schemaVersion: SCHEMA_VERSION, document, pagesWithoutText: [] };
}
