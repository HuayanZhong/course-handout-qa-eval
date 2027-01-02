/**
 * 内容哈希 `contentHash`（`structureRuleVersion v1`，纯确定性、无 Node 内置 / npm 依赖）。
 *
 * 输入钉死：`sha256(canonicalJson({ schemaVersion: 1, pageIndexKind, totalPages, nodes, paragraphs, normalizedBodyText }))`，
 * 不含 `handoutVersionId` / `structureVersion` / `title`（顶层）/ 时间戳；`title` 随节点进入 `nodes`。
 * 哈希为小写 64 位 hex。
 *
 * 纯 TS UTF-8 编码 + SHA-256（不 import `node:crypto` / WebCrypto），跨 Node / Electron 一致。
 */

import { canonicalJson } from "./canonicalize.ts";
import type { NormalizedParagraphSequence, StructureTree } from "./types.ts";

/**
 * 顶层节点 `parentId` 在哈希输入中的固定哨兵值。
 *
 * `StructureNode.parentId` 对顶层节点等于虚拟根 `rootId = handoutVersionId`；若按原值进入哈希，
 * `handoutVersionId` 会经 `parentId` 泄漏进摘要，导致两次独立导入同一源文件（AC-14 / v2.1 补丁 5）
 * 的 `contentHash` 不相等。哈希输入将 `parentId === rootId` 规范化为本常量；非顶层节点保留原父节点 ID，
 * 因此树结构 / 父子关系变化仍会改变摘要。
 */
export const ROOT_PARENT_SENTINEL = "$root" as const;

const SHA256_K: readonly number[] = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function utf8Encode(text: string): number[] {
  const bytes: number[] = [];
  for (const ch of text) {
    const codePoint = ch.codePointAt(0);
    if (codePoint === undefined || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
      // Lone surrogate → U+FFFD replacement, matching standard UTF-8 encoding behavior.
      bytes.push(0xef, 0xbf, 0xbd);
      continue;
    }
    if (codePoint <= 0x7f) {
      bytes.push(codePoint);
    } else if (codePoint <= 0x7ff) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint <= 0xffff) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }
  return bytes;
}

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

/** 纯 TS SHA-256（输入按 UTF-8 编码，输出小写 hex）。 */
export function sha256Hex(text: string): string {
  const bytes = utf8Encode(text);
  const bitLength = bytes.length * 8;
  const bitLengthHigh = Math.floor(bitLength / 0x100000000);
  const bitLengthLow = bitLength >>> 0;

  const padded: number[] = [...bytes, 0x80];
  while (padded.length % 64 !== 56) {
    padded.push(0x00);
  }
  padded.push(
    (bitLengthHigh >>> 24) & 0xff,
    (bitLengthHigh >>> 16) & 0xff,
    (bitLengthHigh >>> 8) & 0xff,
    bitLengthHigh & 0xff,
    (bitLengthLow >>> 24) & 0xff,
    (bitLengthLow >>> 16) & 0xff,
    (bitLengthLow >>> 8) & 0xff,
    bitLengthLow & 0xff,
  );

  const hash: number[] = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const words: number[] = Array.from({ length: 64 }, () => 0);

  for (let blockStart = 0; blockStart < padded.length; blockStart += 64) {
    for (let index = 0; index < 16; index += 1) {
      const offset = blockStart + index * 4;
      words[index] =
        (((padded[offset] ?? 0) << 24) |
          ((padded[offset + 1] ?? 0) << 16) |
          ((padded[offset + 2] ?? 0) << 8) |
          (padded[offset + 3] ?? 0)) >>>
        0;
    }
    for (let index = 16; index < 64; index += 1) {
      const w15 = words[index - 15] ?? 0;
      const w2 = words[index - 2] ?? 0;
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      words[index] = ((words[index - 16] ?? 0) + s0 + (words[index - 7] ?? 0) + s1) >>> 0;
    }

    let a = hash[0] ?? 0;
    let b = hash[1] ?? 0;
    let c = hash[2] ?? 0;
    let d = hash[3] ?? 0;
    let e = hash[4] ?? 0;
    let f = hash[5] ?? 0;
    let g = hash[6] ?? 0;
    let h = hash[7] ?? 0;

    for (let index = 0; index < 64; index += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + (SHA256_K[index] ?? 0) + (words[index] ?? 0)) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    hash[0] = ((hash[0] ?? 0) + a) >>> 0;
    hash[1] = ((hash[1] ?? 0) + b) >>> 0;
    hash[2] = ((hash[2] ?? 0) + c) >>> 0;
    hash[3] = ((hash[3] ?? 0) + d) >>> 0;
    hash[4] = ((hash[4] ?? 0) + e) >>> 0;
    hash[5] = ((hash[5] ?? 0) + f) >>> 0;
    hash[6] = ((hash[6] ?? 0) + g) >>> 0;
    hash[7] = ((hash[7] ?? 0) + h) >>> 0;
  }

  return hash.map((word) => word.toString(16).padStart(8, "0")).join("");
}

/**
 * `contentHash` 的哈希输入对象（字段集合按 v2 / v3 钉死）。
 * 顶层节点 `parentId` 以 `ROOT_PARENT_SENTINEL` 规范化，避免 `handoutVersionId` 进入摘要（AC-14）。
 */
export function contentHashPreimage(
  tree: StructureTree,
  sequence: NormalizedParagraphSequence,
): object {
  const rootId = tree.rootId;
  return {
    schemaVersion: tree.schemaVersion,
    pageIndexKind: tree.pageIndexKind,
    totalPages: tree.totalPages,
    nodes: tree.nodes.map((node) =>
      node.parentId === rootId ? { ...node, parentId: ROOT_PARENT_SENTINEL } : node,
    ),
    paragraphs: sequence.paragraphs,
    normalizedBodyText: sequence.normalizedBodyText,
  };
}

/** 计算 `contentHash = sha256(canonicalJson(preimage))`（小写 64 位 hex）。 */
export function computeContentHash(
  tree: StructureTree,
  sequence: NormalizedParagraphSequence,
): string {
  return sha256Hex(canonicalJson(contentHashPreimage(tree, sequence)));
}
