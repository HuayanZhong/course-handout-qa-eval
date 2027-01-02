import path from "node:path";

import type { DocumentFormat } from "@handout/contracts";

/** 文件魔数辅助：导入校验与解析异常分类共用同一判定。 */

export type FileSignatureKind = "pdf" | "zip" | "ole" | "unknown";

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04] as const;
const ZIP_EMPTY_MAGIC = [0x50, 0x4b, 0x05, 0x06] as const;
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;

function startsWith(bytes: Uint8Array, magic: readonly number[]): boolean {
  if (bytes.length < magic.length) {
    return false;
  }
  return magic.every((value, index) => bytes[index] === value);
}

export function isOleHeader(bytes: Uint8Array): boolean {
  return startsWith(bytes, OLE_MAGIC);
}

export function isZipHeader(bytes: Uint8Array): boolean {
  return startsWith(bytes, ZIP_MAGIC) || startsWith(bytes, ZIP_EMPTY_MAGIC);
}

export function isPdfHeader(bytes: Uint8Array): boolean {
  return startsWith(bytes, PDF_MAGIC);
}

export function detectFileSignature(bytes: Uint8Array): FileSignatureKind {
  if (isPdfHeader(bytes)) {
    return "pdf";
  }
  if (isZipHeader(bytes)) {
    return "zip";
  }
  if (isOleHeader(bytes)) {
    return "ole";
  }
  return "unknown";
}

function containsAscii(bytes: Uint8Array, text: string): boolean {
  const pattern = Array.from(text, (ch) => ch.charCodeAt(0));
  if (pattern.length === 0 || bytes.length < pattern.length) {
    return false;
  }
  outer: for (let start = 0; start <= bytes.length - pattern.length; start += 1) {
    for (let index = 0; index < pattern.length; index += 1) {
      if (bytes[start + index] !== pattern[index]) {
        continue outer;
      }
    }
    return true;
  }
  return false;
}

function containsUtf16Le(bytes: Uint8Array, text: string): boolean {
  const pattern: number[] = [];
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    pattern.push(code & 0xff, (code >> 8) & 0xff);
  }
  if (pattern.length === 0 || bytes.length < pattern.length) {
    return false;
  }
  outer: for (let start = 0; start <= bytes.length - pattern.length; start += 1) {
    for (let index = 0; index < pattern.length; index += 1) {
      if (bytes[start + index] !== pattern[index]) {
        continue outer;
      }
    }
    return true;
  }
  return false;
}

/**
 * 加密 OOXML（DOCX / PPTX）以 OLE 复合文档封装，内含 `EncryptionInfo` / `EncryptedPackage` 流名。
 * 标准 OLE 复合文档内部目录项以 UTF-16LE 保存流名。
 */
export function hasOleEncryptionMarker(bytes: Uint8Array): boolean {
  return (
    containsUtf16Le(bytes, "EncryptedPackage") ||
    containsUtf16Le(bytes, "EncryptionInfo") ||
    containsAscii(bytes, "EncryptedPackage") ||
    containsAscii(bytes, "EncryptionInfo")
  );
}

export function formatFromFileName(fileName: string): DocumentFormat | null {
  const extension = path.extname(fileName).toLowerCase();
  if (extension === ".pdf") {
    return "pdf";
  }
  if (extension === ".pptx") {
    return "pptx";
  }
  if (extension === ".docx") {
    return "docx";
  }
  return null;
}

/** 扩展名与容器魔数一致性：DOCX/PPTX 允许 ZIP（常规）或 OLE（可能加密）容器。 */
export function signatureMatchesFormat(kind: FileSignatureKind, format: DocumentFormat): boolean {
  if (format === "pdf") {
    return kind === "pdf";
  }
  return kind === "zip" || kind === "ole";
}
