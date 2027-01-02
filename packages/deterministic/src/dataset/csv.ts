/**
 * 评测集 / 标注 CSV 解析器（RFC 4180 子集，纯确定性、零 I/O）。
 *
 * 规则（FOMA-36 v3.1 / v2.1 §3.4）：
 * - UTF-8，剥离首个 BOM（U+FEFF）；LF / CRLF / CR 均可作为行结束符；
 * - 引号字段：字段以 `"` 开头时进入引号模式，内部 `""` 转义为 `"`，可含逗号与换行；
 *   闭合引号后只允许逗号 / 行结束符 / EOF，否则 `CSV_MALFORMED_QUOTE`；
 * - 未闭合引号 → `CSV_UNTERMINATED_QUOTE`；
 * - 非引号字段中出现 `"` → `CSV_MALFORMED_QUOTE`；
 * - 完全空行（仅行结束符、无任何字符）忽略；仅含空白字符的行不是空行；
 * - `line` = 该记录在文件中的 1 起始**物理起始行号**（表头为第 1 行，首条数据为第 2 行；
 *   多行引号字段按起始行计）；
 * - 引号字段内的 CRLF / CR 统一规范化为 LF。
 *
 * 纯函数、不读时钟 / 随机 / 环境变量 / locale；相同输入逐字节一致。
 */

/** CSV 首个 BOM 字符。 */
export const CSV_BOM = "\uFEFF" as const;

/** 一条 CSV 记录（不含空行）。 */
export interface CsvRecord {
  /** 1 起始物理起始行号（表头为第 1 行；多行引号字段按起始行计）。 */
  line: number;
  /** 按列顺序的字段原文（不做 trim / 解码；引号已去除、`""` 已还原为 `"`）。 */
  cells: string[];
}

export type CsvParseIssueReason = "CSV_UNTERMINATED_QUOTE" | "CSV_MALFORMED_QUOTE";

/** CSV 语法错误项（仅行号 / 路径 / 原因码，不含正文）。 */
export interface CsvParseIssue {
  line: number;
  path: string;
  reasonCode: CsvParseIssueReason;
}

export type CsvParseResult =
  | { ok: true; records: CsvRecord[] }
  | { ok: false; issues: CsvParseIssue[] };

/** 剥离首个 BOM（若存在）。 */
export function stripCsvBom(content: string): string {
  return content.startsWith(CSV_BOM) ? content.slice(CSV_BOM.length) : content;
}

function isLineBreak(char: string): boolean {
  return char === "\n" || char === "\r";
}

/**
 * 解析 CSV 文本为记录序列（含表头记录；空行已忽略）。
 * 任一语法错误整次失败（返回全部语法错误项，按物理行号升序）。
 */
export function parseCsv(content: string): CsvParseResult {
  const text = stripCsvBom(content);
  const records: CsvRecord[] = [];
  const issues: CsvParseIssue[] = [];
  const issueKeys = new Set<string>();
  const pushSyntaxIssue = (line: number, reasonCode: CsvParseIssueReason): void => {
    // 同一物理行同类语法问题只保留一条，避免畸形文件生成海量重复问题项。
    const key = `${String(line)}:${reasonCode}`;
    if (issueKeys.has(key)) {
      return;
    }
    issueKeys.add(key);
    issues.push({ line, path: "csv", reasonCode });
  };

  let index = 0;
  const length = text.length;
  let physicalLine = 1;
  let recordStartLine = 1;
  let cells: string[] = [];
  let field = "";
  let inQuotes = false;
  let quoteClosed = false;
  let hasRecordContent = false;

  const finishField = (): void => {
    cells.push(field);
    field = "";
    quoteClosed = false;
  };

  const finishRecord = (): void => {
    const record: CsvRecord = { line: recordStartLine, cells };
    records.push(record);
    cells = [];
    field = "";
    quoteClosed = false;
    hasRecordContent = false;
    recordStartLine = physicalLine;
  };

  const advanceLine = (): void => {
    // 调用时 index 指向行结束符起始位置，消费 \r\n / \n / \r 后 physicalLine +1。
    const current = text[index];
    if (current === "\r" && text[index + 1] === "\n") {
      index += 2;
    } else {
      index += 1;
    }
    physicalLine += 1;
  };

  while (index < length) {
    const char = text[index] as string;

    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        quoteClosed = true;
        index += 1;
        continue;
      }
      if (isLineBreak(char)) {
        // 引号内换行：规范化记录为 LF，物理行号递增，内容计入字段。
        const next = text[index + 1];
        if (char === "\r" && next === "\n") {
          index += 2;
        } else {
          index += 1;
        }
        field += "\n";
        physicalLine += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }

    if (char === '"') {
      if (field.length === 0 && !quoteClosed) {
        inQuotes = true;
        hasRecordContent = true;
        index += 1;
        continue;
      }
      pushSyntaxIssue(physicalLine, "CSV_MALFORMED_QUOTE");
      // 跳过该字符继续扫描，以便一次报告全部语法问题。
      index += 1;
      continue;
    }

    if (char === ",") {
      hasRecordContent = true;
      finishField();
      index += 1;
      continue;
    }

    if (isLineBreak(char)) {
      if (!hasRecordContent && field.length === 0 && cells.length === 0) {
        // 完全空行：忽略记录，仅推进物理行号。
        advanceLine();
        recordStartLine = physicalLine;
        continue;
      }
      finishField();
      finishRecord();
      advanceLine();
      recordStartLine = physicalLine;
      continue;
    }

    if (quoteClosed) {
      // 闭合引号后除逗号 / 行结束符 / EOF 外出现其它字符 → 非法引号。
      pushSyntaxIssue(physicalLine, "CSV_MALFORMED_QUOTE");
      field += char;
      index += 1;
      continue;
    }

    hasRecordContent = true;
    field += char;
    index += 1;
  }

  if (inQuotes) {
    pushSyntaxIssue(recordStartLine, "CSV_UNTERMINATED_QUOTE");
  } else if (hasRecordContent || field.length > 0 || cells.length > 0) {
    finishField();
    finishRecord();
  }

  if (issues.length > 0) {
    issues.sort((a, b) => a.line - b.line);
    return { ok: false, issues };
  }
  return { ok: true, records };
}
