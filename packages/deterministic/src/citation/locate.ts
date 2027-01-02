/**
 * 引用原文逐字定位 —— 纯确定性实现。
 * 仅在被引片段文本内按 `normalize` 规则做连续子串定位，返回原始文本（UTF-16）偏移；
 * 不跨片段拼接。在线问答与模块 4 评测复用同一实现。
 */

import { normalizeWithOffsets } from "./normalize.ts";

export interface LocateQuotedTextInput {
  chunkText: string;
  quotedText: string;
}

export type LocateQuotedTextResult =
  | { found: true; charStart: number; charEnd: number }
  | { found: false };

export function locateQuotedText(input: LocateQuotedTextInput): LocateQuotedTextResult {
  const quote = normalizeWithOffsets(input.quotedText);
  if (quote.text.length === 0) {
    return { found: false };
  }
  const chunk = normalizeWithOffsets(input.chunkText);
  const matchIndex = chunk.text.indexOf(quote.text);
  if (matchIndex === -1) {
    return { found: false };
  }
  const matchEnd = matchIndex + quote.text.length; // 规范化文本中的排他结束下标
  const charStart = chunk.startOffsets[matchIndex];
  const charEnd = chunk.endOffsets[matchEnd - 1];
  if (charStart === undefined || charEnd === undefined) {
    return { found: false };
  }
  return { found: true, charStart, charEnd };
}
