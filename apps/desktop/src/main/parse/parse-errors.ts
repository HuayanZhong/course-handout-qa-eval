import type { ParseErrorType } from "@handout/contracts";

/** 解析器 / 工作单元产出的版本常量（与 `apps/desktop/package.json` 精确版本一致）。 */
export const PDF_PARSER_NAME = "pdfjs-dist";
export const PDF_PARSER_VERSION = "6.5.438";
export const DOCX_PARSER_NAME = "mammoth";
export const DOCX_PARSER_VERSION = "1.13.1";
export const PPTX_PARSER_NAME = "officeparser";
export const PPTX_PARSER_VERSION = "5.2.2";

export class ParseAdapterError extends Error {
  readonly errorType: ParseErrorType;

  constructor(errorType: ParseErrorType, message?: string) {
    super(message ?? errorType);
    this.name = "ParseAdapterError";
    this.errorType = errorType;
  }
}

export class ParseCancelledError extends Error {
  constructor() {
    super("parse cancelled");
    this.name = "ParseCancelledError";
  }
}

/** AbortSignal 是否已中止（辅助函数避免 TS 对只读属性的跨 await 窄化）。 */
export function isSignalAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}
