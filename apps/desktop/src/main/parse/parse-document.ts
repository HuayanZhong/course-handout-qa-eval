import fs from "node:fs";

import { extractedDocumentSchema } from "@handout/contracts";
import type { DocumentFormat } from "@handout/contracts";

import { parseDocxDocument } from "./docx-parser.ts";
import { ParseAdapterError } from "./parse-errors.ts";
import type { ParseDocumentOptions, ParseWorkerOutput } from "./parse-types.ts";
import { parsePdfDocument } from "./pdf-parser.ts";
import { parsePptxDocument } from "./pptx-parser.ts";

export interface ParseDocumentRequest {
  filePath: string;
  format: DocumentFormat;
  /** 解析临时目录（写入 TEMP / TMP / TMPDIR，解析库解包文件只落此目录）。 */
  tmpDir?: string;
}

let envQueue: Promise<unknown> = Promise.resolve();

async function withTempDirEnv<T>(tmpDir: string | undefined, run: () => Promise<T>): Promise<T> {
  if (tmpDir === undefined || tmpDir.length === 0) {
    return run();
  }
  const operation = async (): Promise<T> => {
    await fs.promises.mkdir(tmpDir, { recursive: true });
    const keys = ["TEMP", "TMP", "TMPDIR"] as const;
    const previous = keys.map((key) => process.env[key]);
    for (const key of keys) {
      process.env[key] = tmpDir;
    }
    try {
      return await run();
    } finally {
      keys.forEach((key, index) => {
        const value = previous[index];
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      });
    }
  };
  const result = envQueue.then(operation, operation);
  envQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

/** 按格式分发到确定性解析适配器，并校验输出符合 `ExtractedDocument` 契约。 */
export async function parseDocumentToExtracted(
  request: ParseDocumentRequest,
  options: ParseDocumentOptions = {},
): Promise<ParseWorkerOutput> {
  const output = await withTempDirEnv(request.tmpDir, async () => {
    switch (request.format) {
      case "pdf":
        return parsePdfDocument(request.filePath, options);
      case "docx":
        return parseDocxDocument(request.filePath, options);
      case "pptx":
        return parsePptxDocument(request.filePath, options);
      default:
        throw new ParseAdapterError("CORRUPTED_FILE", "unsupported format");
    }
  });
  const parsed = extractedDocumentSchema.safeParse(output.document);
  if (!parsed.success) {
    throw new ParseAdapterError("PARSE_INTERNAL_ERROR", "parser output violated contract");
  }
  return { ...output, document: parsed.data };
}
