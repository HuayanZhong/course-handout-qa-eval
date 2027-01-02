/**
 * 脱敏结构化日志（白名单字段；禁止正文、完整本地路径、密钥、Authorization）。
 *
 * 仅以下字段可进入日志；未知字段一律丢弃，字符串值进一步截断 / 路径脱敏。
 */

export const STRUCTURED_LOG_FIELDS = [
  "requestId",
  "handoutVersionId",
  "parseJobId",
  "stage",
  "status",
  "durationMs",
  "errorCode",
  "reasonCode",
  "errorType",
  "nodeId",
] as const;

export type StructuredLogField = (typeof STRUCTURED_LOG_FIELDS)[number];

export type StructuredLogValue = string | number | boolean;

export type StructuredLogFields = Partial<Record<StructuredLogField, StructuredLogValue>>;

export type LogLevel = "info" | "warn" | "error";

export interface StructuredLogRecord extends StructuredLogFields {
  ts: string;
  level: LogLevel;
  event: string;
}

export interface StructuredLogger {
  info(event: string, fields?: StructuredLogFields): void;
  warn(event: string, fields?: StructuredLogFields): void;
  error(event: string, fields?: StructuredLogFields): void;
}

export interface StructuredLoggerOptions {
  sink?: (line: string) => void;
  now?: () => string;
}

const FIELD_ALLOWLIST: ReadonlySet<string> = new Set<string>(STRUCTURED_LOG_FIELDS);
const SAFE_EVENT_PATTERN = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const MAX_VALUE_LENGTH = 120;

function sanitizeValue(value: StructuredLogValue): StructuredLogValue {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return "";
  }
  // 路径 / URL / 疑似正文（含空白的长串）一律不落日志。
  if (/[\\/]/.test(trimmed) || /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    return "[redacted]";
  }
  if (/\s/.test(trimmed) && trimmed.length > 32) {
    return "[redacted]";
  }
  if (trimmed.length > MAX_VALUE_LENGTH) {
    return `${trimmed.slice(0, MAX_VALUE_LENGTH)}…`;
  }
  return trimmed;
}

function sanitizeFields(fields: StructuredLogFields | undefined): StructuredLogFields {
  const result: Record<string, StructuredLogValue> = {};
  if (fields === undefined) {
    return result;
  }
  for (const [key, value] of Object.entries(fields)) {
    if (!FIELD_ALLOWLIST.has(key)) {
      continue;
    }
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
      continue;
    }
    if (typeof value === "number" && !Number.isFinite(value)) {
      continue;
    }
    result[key] = sanitizeValue(value);
  }
  return result as StructuredLogFields;
}

export function createStructuredLogger(options: StructuredLoggerOptions = {}): StructuredLogger {
  const sink = options.sink ?? ((line: string) => process.stdout.write(`${line}\n`));
  const now = options.now ?? (() => new Date().toISOString());

  const write = (level: LogLevel, event: string, fields?: StructuredLogFields): void => {
    if (!SAFE_EVENT_PATTERN.test(event)) {
      return;
    }
    const record: Record<string, unknown> = {
      ts: now(),
      level,
      event,
      ...sanitizeFields(fields),
    };
    try {
      sink(JSON.stringify(record));
    } catch {
      // 日志失败不得影响业务流程。
    }
  };

  return {
    info: (event, fields) => write("info", event, fields),
    warn: (event, fields) => write("warn", event, fields),
    error: (event, fields) => write("error", event, fields),
  };
}

/** 禁用日志（测试 / 无日志场景）。 */
export const NOOP_LOGGER: StructuredLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
