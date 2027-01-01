/**
 * 预览文本截断（`textPreview` / `normalizedTextPreview` ≤80 字符，不写日志、不泄露正文全文）。
 * 同时满足契约 `z.string().max(80)`（按 UTF-16 code unit 计）与「≤80 码点」双重上限，
 * 不拆分代理对。
 */

import { codePointLength } from "../text/code-point.ts";

export function truncatePreview(text: string, maxChars: number): string {
  if (!Number.isInteger(maxChars) || maxChars < 1) {
    throw new RangeError(`maxChars must be an integer >= 1; got ${String(maxChars)}`);
  }
  if (text.length <= maxChars && codePointLength(text) <= maxChars) {
    return text;
  }
  let result = "";
  let codePointsUsed = 0;
  for (const ch of text) {
    if (codePointsUsed >= maxChars || result.length + ch.length > maxChars) {
      break;
    }
    result += ch;
    codePointsUsed += 1;
  }
  return result;
}
