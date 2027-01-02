/**
 * 浏览器下载与文件名清理（纯前端工具；只服务客户端导出 PNG / CSV，不触发网络请求）。
 */

const INVALID_FILE_NAME_CHARS: ReadonlySet<string> = new Set([
  "/",
  "\\",
  ":",
  "*",
  "?",
  '"',
  "<",
  ">",
  "|",
]);

function isForbiddenFileNameChar(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return code < 0x20 || code === 0x7f || INVALID_FILE_NAME_CHARS.has(char);
}

/** 清理为安全展示文件名：去掉路径分隔符 / 控制字符 / 盘符前缀，保留中文；非法或空回退默认名。 */
export function sanitizeFileName(fileName: string | undefined, fallback: string): string {
  const base = (fileName ?? "").split(/[\\/]/).pop() ?? "";
  let cleaned = "";
  for (const char of base) {
    cleaned += isForbiddenFileNameChar(char) ? "_" : char;
  }
  cleaned = cleaned.replace(/[. ]+$/g, "").trim();
  if (cleaned === "" || cleaned === "." || cleaned === "..") {
    return fallback;
  }
  return cleaned;
}

/** 确保文件名带指定扩展名（不重复追加）。 */
export function withExtension(fileName: string, extension: string): string {
  const suffix = extension.startsWith(".") ? extension : `.${extension}`;
  return fileName.toLowerCase().endsWith(suffix.toLowerCase()) ? fileName : `${fileName}${suffix}`;
}

/**
 * 触发浏览器下载（`<a download>` 点击）；不发起任何网络请求。
 * 在无 DOM 环境下为空操作，返回是否实际触发。
 */
export function triggerBrowserDownload(href: string, fileName: string): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = fileName;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  return true;
}

/** 下载 Blob（客户端本地生成，不联网）；返回本次使用的文件名。无 ObjectURL 能力时不触发下载。 */
export function downloadBlob(blob: Blob, fileName: string): string {
  const safeName = sanitizeFileName(fileName, "download");
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    return safeName;
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    triggerBrowserDownload(objectUrl, safeName);
  } finally {
    if (typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(objectUrl);
    }
  }
  return safeName;
}
