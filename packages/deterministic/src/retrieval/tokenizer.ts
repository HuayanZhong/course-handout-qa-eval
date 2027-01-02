/**
 * 确定性分词器（IndexModule 与 RetrievalModule 共用同一实现与版本，不双写）。
 *
 * 算法（版本 `handout-fts-v1`，全部纯函数、无时钟 / 随机 / 环境依赖）：
 * 1. NFKC 规范化 + 小写；
 * 2. 连续汉字（Script=Han）片段按相邻二元组（bigram）切分，长度 1 的片段保留单字；
 * 3. 非汉字字母 / 数字连续片段整体作为一个小写词元；
 * 4. 其他字符（空白、标点、符号）作为分隔符；
 * 5. 查询侧额外过滤确定性停用词并去重。
 *
 * 与 PostgreSQL 全文检索配合：索引侧 `tsv = to_tsvector('simple', buildTsvectorText(text))`，
 * 查询侧 `buildTsquery(query)` 生成带单引号转义的合法 tsquery 文本（词元间以 `|` 连接）。
 */

/** 分词器 / 词典版本（写入配置快照与索引元数据，不一致时 `INDEX_NOT_READY`）。 */
export const TOKENIZER_VERSION = "handout-fts-v1";

/** 停用词表（确定性、无外部词典；仅查询侧过滤）。 */
const STOPWORDS: ReadonlySet<string> = new Set([
  // 中文虚词 / 疑问词（以 bigram 形态出现时匹配）
  "的",
  "了",
  "是",
  "在",
  "和",
  "与",
  "及",
  "或",
  "吗",
  "呢",
  "啊",
  "请",
  "请问",
  "什么",
  "怎么",
  "怎样",
  "如何",
  "为什么",
  "为何",
  "哪些",
  "哪个",
  "哪里",
  "是否",
  "这个",
  "那个",
  "这些",
  "那些",
  "关于",
  "以及",
  "对于",
  "一个",
  "一下",
  // 英文功能词
  "a",
  "an",
  "the",
  "of",
  "is",
  "are",
  "was",
  "were",
  "be",
  "to",
  "in",
  "on",
  "for",
  "and",
  "or",
  "what",
  "how",
  "why",
  "which",
  "who",
  "when",
  "where",
  "does",
  "do",
  "did",
  "can",
  "could",
  "please",
]);

const HAN_CHAR_RE = /\p{Script=Han}/u;
const WORD_CHAR_RE = /[\p{L}\p{N}]/u;

function isHan(codePoint: string): boolean {
  return HAN_CHAR_RE.test(codePoint);
}

function isWordChar(codePoint: string): boolean {
  return !isHan(codePoint) && WORD_CHAR_RE.test(codePoint);
}

/** 把文本切成确定性词元序列（供索引侧预分词 / 调试；保留顺序与重复）。 */
export function tokenize(text: string): string[] {
  const normalized = text.normalize("NFKC").toLowerCase();
  const tokens: string[] = [];
  let hanRun: string[] = [];
  let word = "";

  const flushHan = (): void => {
    if (hanRun.length === 1) {
      tokens.push(hanRun[0] as string);
    } else if (hanRun.length >= 2) {
      for (let index = 0; index + 1 < hanRun.length; index += 1) {
        tokens.push(`${hanRun[index]}${hanRun[index + 1]}`);
      }
    }
    hanRun = [];
  };
  const flushWord = (): void => {
    if (word.length > 0) {
      tokens.push(word);
      word = "";
    }
  };

  for (const char of normalized) {
    if (isHan(char)) {
      flushWord();
      hanRun.push(char);
    } else if (isWordChar(char)) {
      flushHan();
      word += char;
    } else {
      flushHan();
      flushWord();
    }
  }
  flushHan();
  flushWord();
  return tokens;
}

/** 索引侧预分词文本：词元以单个空格连接，供 `to_tsvector('simple', ...)` 使用。 */
export function buildTsvectorText(text: string): string {
  return tokenize(text).join(" ");
}

/** 查询侧词元：在 `tokenize` 基础上过滤停用词并保序去重。 */
export function tokenizeQuery(query: string): string[] {
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const token of tokenize(query)) {
    if (STOPWORDS.has(token)) {
      continue;
    }
    if (seen.has(token)) {
      continue;
    }
    seen.add(token);
    tokens.push(token);
  }
  return tokens;
}

function escapeTsqueryLexeme(token: string): string {
  // 词元以单引号包裹；内部单引号与反斜杠按 PostgreSQL 字面量规则双写。
  return `'${token.replaceAll("\\", "\\\\").replaceAll("'", "''")}'`;
}

function toTsqueryTokens(input: string | readonly string[]): string[] {
  const raw = typeof input === "string" ? tokenizeQuery(input) : input;
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const candidate of raw) {
    const token = candidate.trim();
    if (token.length === 0 || seen.has(token)) {
      continue;
    }
    seen.add(token);
    tokens.push(token);
  }
  return tokens;
}

/**
 * 由查询文本或词元列表生成合法 PostgreSQL tsquery 文本（词元间 OR，单引号安全转义）。
 * 无有效词元时返回空串（调用方应跳过全文检索通道）。
 */
export function buildTsquery(queryOrTokens: string | readonly string[]): string {
  return toTsqueryTokens(queryOrTokens).map(escapeTsqueryLexeme).join(" | ");
}
