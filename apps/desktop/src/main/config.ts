/** 桌面主进程运行期配置（可由环境变量 / 构造参数覆盖；不写死业务阈值以外的东西）。 */

export const DEFAULT_MAX_IMPORT_BYTES = 100 * 1024 * 1024;
export const DEFAULT_PARSE_TIMEOUT_MS = 60_000;
export const DEFAULT_PROGRESS_THROTTLE_MS = 200;

export interface DesktopConfig {
  readonly workspaceRoot: string;
  /** 单文件导入大小上限（字节），默认 100 MiB。 */
  readonly maxImportBytes: number;
  /** 单次解析超时（毫秒），默认 60s。 */
  readonly parseTimeoutMs: number;
  /** 进度事件节流窗口（毫秒）。 */
  readonly progressThrottleMs: number;
}

export interface DesktopConfigOverrides {
  maxImportBytes?: number;
  parseTimeoutMs?: number;
  progressThrottleMs?: number;
}

function parsePositiveIntEnv(name: string): number | undefined {
  const raw = process.env[name];
  if (raw === undefined || raw.trim().length === 0) {
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    return undefined;
  }
  return value;
}

function positiveInt(value: number, fallback: number, name: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer; got ${String(value)}`);
  }
  return value;
}

export function resolveDesktopConfig(
  workspaceRoot: string,
  overrides: DesktopConfigOverrides = {},
): DesktopConfig {
  if (workspaceRoot.trim().length === 0) {
    throw new RangeError("workspaceRoot must not be empty");
  }
  const maxImportBytes =
    overrides.maxImportBytes ??
    parsePositiveIntEnv("HANDOUT_MAX_IMPORT_BYTES") ??
    DEFAULT_MAX_IMPORT_BYTES;
  const parseTimeoutMs =
    overrides.parseTimeoutMs ??
    parsePositiveIntEnv("HANDOUT_PARSE_TIMEOUT_MS") ??
    DEFAULT_PARSE_TIMEOUT_MS;
  const progressThrottleMs = overrides.progressThrottleMs ?? DEFAULT_PROGRESS_THROTTLE_MS;
  return {
    workspaceRoot,
    maxImportBytes: positiveInt(maxImportBytes, DEFAULT_MAX_IMPORT_BYTES, "maxImportBytes"),
    parseTimeoutMs: positiveInt(parseTimeoutMs, DEFAULT_PARSE_TIMEOUT_MS, "parseTimeoutMs"),
    progressThrottleMs: positiveInt(
      progressThrottleMs,
      DEFAULT_PROGRESS_THROTTLE_MS,
      "progressThrottleMs",
    ),
  };
}
