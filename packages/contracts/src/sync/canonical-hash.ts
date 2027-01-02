import { canonicalJson } from "../canonical/json.ts";
import type { SyncObject } from "./sync-objects.ts";

/**
 * 同步载荷哈希辅助（FOMA-37 架构师裁决 B-2）。
 *
 * - `canonicalJson` 单一实现位于 `packages/contracts/src/canonical/json.ts`（deterministic 侧 re-export）；
 * - `sha256Hex` 保留在 `@handout/deterministic`；本文件**不实现 SHA-256**，仅供消费方
 *   （`apps/api` / `apps/desktop` 主进程，可依赖 deterministic）计算
 *   `sha256Hex(canonicalJson(buildSyncPayloadHashPreimage(input)))`；
 * - 纯函数、零 I/O、不读时钟 / 随机 / 环境变量。
 */

/** `payload_hash` 的规范化 JSON 预映像（不含 `clientBatchKey` 与 `displayMeta`）。 */
export interface SyncPayloadHashPreimageInput {
  schemaVersion: "1";
  handoutVersionId: string;
  reasonHint?: "initial" | "resync" | "reindex";
  objects: readonly SyncObject[];
}

export interface SyncPayloadHashPreimage {
  schemaVersion: "1";
  handoutVersionId: string;
  reasonHint?: "initial" | "resync" | "reindex";
  objects: readonly SyncObject[];
}

/** 构建 `payload_hash` 预映像：`{ schemaVersion, handoutVersionId, reasonHint?, objects }`。 */
export function buildSyncPayloadHashPreimage(
  input: SyncPayloadHashPreimageInput,
): SyncPayloadHashPreimage {
  return {
    schemaVersion: input.schemaVersion,
    handoutVersionId: input.handoutVersionId,
    ...(input.reasonHint !== undefined ? { reasonHint: input.reasonHint } : {}),
    objects: input.objects,
  };
}

/** 返回预映像的规范 JSON 文本（供消费方拼接 SHA-256 与契约测试固定向量）。 */
export function stringifySyncPayloadHashPreimage(input: SyncPayloadHashPreimageInput): string {
  return canonicalJson(buildSyncPayloadHashPreimage(input));
}

/** 字符串按 UTF-8 编码后的字节数（无额外分配；孤立代理项按 U+FFFD 计 3 字节，与 `TextEncoder` 一致）。 */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}
