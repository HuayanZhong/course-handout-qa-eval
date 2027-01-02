/**
 * 顶栏上下文选择持久化（FOMA-33 计划 v2 §3.4 / 架构师评审 #9）：
 * 仅在同一标签页 `sessionStorage` 保存 ID 字段（键 `handout:app-context`），值经字段白名单校验，
 * 仅在浏览器环境访问；不保存讲义正文、问题 / 回答、token 或任何密钥。
 */
export const APP_CONTEXT_STORAGE_KEY = "handout:app-context";

const ALLOWED_SELECTION_KEYS = [
  "selectedCourseId",
  "selectedHandoutId",
  "selectedHandoutVersionId",
] as const;

type SelectionKey = (typeof ALLOWED_SELECTION_KEYS)[number];

export interface AppContextSelection {
  selectedCourseId?: string;
  selectedHandoutId?: string;
  selectedHandoutVersionId?: string;
}

export const EMPTY_APP_CONTEXT_SELECTION: AppContextSelection = {};

function isSelectionKey(key: string): key is SelectionKey {
  return (ALLOWED_SELECTION_KEYS as readonly string[]).includes(key);
}

/**
 * 严格校验持久化值：必须是普通对象，键只能是三个 ID 字段之一，值必须是非空字符串；
 * 出现未知键 / 非法类型 / 空字符串一律判非法（返回 `null`）。
 */
export function parseAppContextSelection(raw: unknown): AppContextSelection | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const selection: AppContextSelection = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!isSelectionKey(key)) {
      return null;
    }
    if (typeof value !== "string" || value.length === 0) {
      return null;
    }
    selection[key] = value;
  }
  return selection;
}

function getSessionStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** 读取会话上下文 ID；缺失 / 非法 JSON / 校验失败时返回空选择（不抛错）。 */
export function loadAppContextSelection(): AppContextSelection {
  const storage = getSessionStorage();
  if (storage === null) {
    return EMPTY_APP_CONTEXT_SELECTION;
  }
  let raw: string | null = null;
  try {
    raw = storage.getItem(APP_CONTEXT_STORAGE_KEY);
  } catch {
    return EMPTY_APP_CONTEXT_SELECTION;
  }
  if (raw === null) {
    return EMPTY_APP_CONTEXT_SELECTION;
  }
  try {
    return parseAppContextSelection(JSON.parse(raw) as unknown) ?? EMPTY_APP_CONTEXT_SELECTION;
  } catch {
    return EMPTY_APP_CONTEXT_SELECTION;
  }
}

/** 写入会话上下文 ID；空选择时移除键（避免无意义的存储项）。 */
export function saveAppContextSelection(selection: AppContextSelection): void {
  const validated = parseAppContextSelection(selection);
  if (validated === null) {
    return;
  }
  const storage = getSessionStorage();
  if (storage === null) {
    return;
  }
  const hasSelection = Object.keys(validated).length > 0;
  try {
    if (hasSelection) {
      storage.setItem(APP_CONTEXT_STORAGE_KEY, JSON.stringify(validated));
    } else {
      storage.removeItem(APP_CONTEXT_STORAGE_KEY);
    }
  } catch {
    // 存储不可用（隐私模式 / 配额）时静默降级为仅内存上下文。
  }
}

export function clearAppContextSelection(): void {
  const storage = getSessionStorage();
  if (storage === null) {
    return;
  }
  try {
    storage.removeItem(APP_CONTEXT_STORAGE_KEY);
  } catch {
    // 同上，忽略存储异常。
  }
}
