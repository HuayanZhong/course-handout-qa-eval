import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { ErrorCode } from "@handout/contracts";

import { AppErrorException, createAppError } from "../errors.ts";

const RENAME_RETRY_DELAYS_MS = [10, 25, 50, 100, 200] as const;
const RETRYABLE_FS_CODES = new Set(["EPERM", "EBUSY", "EACCES", "ENOTEMPTY"]);

export interface AtomicWriteHooks {
  /** 测试用注入点：在 rename 提交前触发（抛错模拟中断）。 */
  beforeRename?: (destination: string) => void | Promise<void>;
}

export interface AtomicWriteOptions {
  hooks?: AtomicWriteHooks;
  errorCode?: ErrorCode;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function errorCodeOf(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

function writeError(code: ErrorCode, guidance?: string): AppErrorException {
  return new AppErrorException(
    createAppError({
      code,
      ...(code === "WORKSPACE_ACCESS_DENIED"
        ? { message: "工作区写入失败", guidance: guidance ?? "请检查磁盘空间与文件占用后重试" }
        : { guidance }),
    }),
  );
}

export function isRetryableFsError(error: unknown): boolean {
  const code = errorCodeOf(error);
  return code !== undefined && RETRYABLE_FS_CODES.has(code);
}

/** 带有限重试的 rename（Windows 文件占用 / 杀毒软件锁释放窗口）。 */
export async function renameWithRetry(source: string, destination: string): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= RENAME_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      await fs.promises.rename(source, destination);
      return;
    } catch (error) {
      lastError = error;
      if (!isRetryableFsError(error) || attempt === RENAME_RETRY_DELAYS_MS.length) {
        break;
      }
      const delay = RENAME_RETRY_DELAYS_MS[attempt] ?? 200;
      await sleep(delay);
    }
  }
  throw lastError;
}

async function unlinkQuietly(filePath: string): Promise<void> {
  try {
    await fs.promises.unlink(filePath);
  } catch {
    // 临时文件清理失败不覆盖原始错误。
  }
}

async function writeTempFile(tempPath: string, data: string | Uint8Array): Promise<void> {
  const handle = await fs.promises.open(tempPath, "w");
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * 原子写：同目录临时文件 → fsync → rename 覆盖。
 * 失败时清理临时文件并抛出统一错误（有限重试不静默丢数据）。
 */
export async function writeFileAtomic(
  destination: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions = {},
): Promise<void> {
  const errorCode = options.errorCode ?? "WORKSPACE_ACCESS_DENIED";
  const directory = path.dirname(destination);
  const tempPath = path.join(
    directory,
    `.${path.basename(destination)}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`,
  );
  try {
    await fs.promises.mkdir(directory, { recursive: true });
    await writeTempFile(tempPath, data);
    if (options.hooks?.beforeRename !== undefined) {
      await options.hooks.beforeRename(destination);
    }
    await renameWithRetry(tempPath, destination);
  } catch (error) {
    await unlinkQuietly(tempPath);
    if (error instanceof AppErrorException) {
      throw error;
    }
    throw writeError(errorCode);
  }
}

export async function writeJsonAtomic(
  destination: string,
  value: unknown,
  options: AtomicWriteOptions = {},
): Promise<void> {
  await writeFileAtomic(destination, `${JSON.stringify(value, null, 2)}\n`, options);
}

/** 追加一行 NDJSON（追加 + fsync；Windows 文件占用时有限重试）。 */
export async function appendNdjsonLine(
  filePath: string,
  value: unknown,
  options: AtomicWriteOptions = {},
): Promise<void> {
  const errorCode = options.errorCode ?? "WORKSPACE_ACCESS_DENIED";
  const directory = path.dirname(filePath);
  const line = `${JSON.stringify(value)}\n`;
  let lastError: unknown;
  for (let attempt = 0; attempt <= RENAME_RETRY_DELAYS_MS.length; attempt += 1) {
    let handle: fs.promises.FileHandle | undefined;
    try {
      await fs.promises.mkdir(directory, { recursive: true });
      if (options.hooks?.beforeRename !== undefined) {
        await options.hooks.beforeRename(filePath);
      }
      handle = await fs.promises.open(filePath, "a");
      await handle.writeFile(line, "utf8");
      await handle.sync();
      await handle.close();
      handle = undefined;
      return;
    } catch (error) {
      lastError = error;
      if (handle !== undefined) {
        try {
          await handle.close();
        } catch {
          // ignore close failure
        }
      }
      if (error instanceof AppErrorException) {
        throw error;
      }
      if (!isRetryableFsError(error) || attempt === RENAME_RETRY_DELAYS_MS.length) {
        break;
      }
      await sleep(RENAME_RETRY_DELAYS_MS[attempt] ?? 200);
    }
  }
  throw lastError instanceof AppErrorException ? lastError : writeError(errorCode);
}

export async function writeTextFileRewriting(
  filePath: string,
  content: string,
  options: AtomicWriteOptions = {},
): Promise<void> {
  await writeFileAtomic(filePath, content, options);
}

export async function pathExists(filePath: string): Promise<boolean> {
  try {
    await fs.promises.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function removeDirectoryRecursive(target: string): Promise<void> {
  await fs.promises.rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}

export async function emptyDirectory(target: string): Promise<void> {
  await fs.promises.mkdir(target, { recursive: true });
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(target, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    await fs.promises.rm(path.join(target, entry.name), {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
  }
}

export async function copyFileWithSha256(
  sourcePath: string,
  destinationPath: string,
): Promise<{ sizeBytes: number; sha256: string }> {
  const hash = createHash("sha256");
  await fs.promises.mkdir(path.dirname(destinationPath), { recursive: true });
  const tempPath = `${destinationPath}.copy-${randomUUID().slice(0, 8)}`;
  let sizeBytes = 0;
  try {
    const input = fs.createReadStream(sourcePath);
    const output = fs.createWriteStream(tempPath);
    await new Promise<void>((resolve, reject) => {
      input.on("data", (chunk: Buffer | string) => {
        const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
        hash.update(buffer);
        sizeBytes += buffer.length;
      });
      input.on("error", reject);
      output.on("error", reject);
      output.on("finish", resolve);
      input.pipe(output);
    });
    await renameWithRetry(tempPath, destinationPath);
    return { sizeBytes, sha256: hash.digest("hex") };
  } catch (error) {
    await unlinkQuietly(tempPath);
    if (error instanceof AppErrorException) {
      throw error;
    }
    throw new AppErrorException(
      createAppError({
        code: "IMPORT_REJECTED",
        message: "无法复制所选文件到本地工作区",
        guidance: "请检查文件是否可读以及磁盘空间",
      }),
    );
  }
}

export async function sha256FileHex(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk: Buffer | string) => {
      hash.update(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    });
    stream.on("error", reject);
    stream.on("end", resolve);
  });
  return hash.digest("hex");
}
