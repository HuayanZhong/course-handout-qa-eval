/**
 * 同步载荷哈希所需的纯函数实现（`canonicalJson` 规则 + SHA-256 + UTF-8 字节计数）。
 *
 * - `packages/contracts` 按包边界只能依赖 `zod`、不可依赖 `@handout/deterministic` 或 Node 内置模块，
 *   而 `payload_hash` 是 wire 契约的一部分（计划 v2 §B-1 允许「契约内等价纯函数」）；
 * - 规范化规则与 `@handout/deterministic` 的 `canonicalJson` 逐字节一致：对象键按 Unicode 码点序排序、
 *   数组保序、`undefined` 对象键省略、仅接受 JSON 值、字符串转义与 `JSON.stringify` 一致；
 * - 纯函数、零 I/O、不读时钟 / 随机 / 环境变量。

 */

function compareCodePoints(left: string, right: string): number {
  const leftIterator = left[Symbol.iterator]();
  const rightIterator = right[Symbol.iterator]();
  for (;;) {
    const leftNext = leftIterator.next();
    const rightNext = rightIterator.next();
    if (leftNext.done === true && rightNext.done === true) {
      return 0;
    }
    if (leftNext.done === true) {
      return -1;
    }
    if (rightNext.done === true) {
      return 1;
    }
    const leftCodePoint = leftNext.value.codePointAt(0) ?? 0;
    const rightCodePoint = rightNext.value.codePointAt(0) ?? 0;
    if (leftCodePoint !== rightCodePoint) {
      return leftCodePoint < rightCodePoint ? -1 : 1;
    }
  }
}

/** 确定性规范 JSON（与 `@handout/deterministic` 的 `canonicalJson` 规则等价）。 */
export function canonicalSyncJson(value: unknown): string {
  if (value === null) {
    return "null";
  }
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) {
        throw new TypeError("canonicalJson: non-finite number is not a JSON value");
      }
      return JSON.stringify(value);
    case "string":
      return JSON.stringify(value);
    case "undefined":
      throw new TypeError("canonicalJson: undefined is not a JSON value");
    case "bigint":
    case "symbol":
    case "function":
      throw new TypeError(`canonicalJson: ${typeof value} is not a JSON value`);
    case "object":
      break;
  }
  if (Array.isArray(value)) {
    const items: string[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const item: unknown = value[index];
      if (item === undefined) {
        throw new TypeError("canonicalJson: undefined array element is not a JSON value");
      }
      items.push(canonicalSyncJson(item));
    }
    return `[${items.join(",")}]`;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError("canonicalJson: only plain objects are supported");
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .toSorted(compareCodePoints);
  const entries = keys.map((key) => `${JSON.stringify(key)}:${canonicalSyncJson(record[key])}`);
  return `{${entries.join(",")}}`;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INITIAL_HASH = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

function rotateRight(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

/** 把字符串按 UTF-8 编码为字节（孤立代理项按 U+FFFD 编码，与 `TextEncoder` 一致）。 */
function utf8Encode(text: string): Uint8Array {
  const output = new Uint8Array(text.length * 3);
  let position = 0;
  for (const character of text) {
    let codePoint = character.codePointAt(0) ?? 0;
    if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
      codePoint = 0xfffd;
    }
    if (codePoint <= 0x7f) {
      output[position] = codePoint;
      position += 1;
    } else if (codePoint <= 0x7ff) {
      output[position] = 0xc0 | (codePoint >> 6);
      output[position + 1] = 0x80 | (codePoint & 0x3f);
      position += 2;
    } else if (codePoint <= 0xffff) {
      output[position] = 0xe0 | (codePoint >> 12);
      output[position + 1] = 0x80 | ((codePoint >> 6) & 0x3f);
      output[position + 2] = 0x80 | (codePoint & 0x3f);
      position += 3;
    } else {
      output[position] = 0xf0 | (codePoint >> 18);
      output[position + 1] = 0x80 | ((codePoint >> 12) & 0x3f);
      output[position + 2] = 0x80 | ((codePoint >> 6) & 0x3f);
      output[position + 3] = 0x80 | (codePoint & 0x3f);
      position += 4;
    }
  }
  return output.subarray(0, position);
}

function sha256Bytes(input: Uint8Array): Uint8Array {
  const bitLength = input.length * 8;
  const paddedLength = Math.ceil((input.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(input);
  padded[input.length] = 0x80;
  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLength / 0x1_0000_0000);
  const lowBits = bitLength >>> 0;
  view.setUint32(paddedLength - 8, highBits, false);
  view.setUint32(paddedLength - 4, lowBits, false);

  const hash = Uint32Array.from(SHA256_INITIAL_HASH);
  const schedule = new Uint32Array(64);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      schedule[index] = view.getUint32(offset + index * 4, false);
    }
    for (let index = 16; index < 64; index += 1) {
      const w15 = schedule[index - 15] ?? 0;
      const w2 = schedule[index - 2] ?? 0;
      const s0 = rotateRight(w15, 7) ^ rotateRight(w15, 18) ^ (w15 >>> 3);
      const s1 = rotateRight(w2, 17) ^ rotateRight(w2, 19) ^ (w2 >>> 10);
      schedule[index] = ((schedule[index - 16] ?? 0) + s0 + (schedule[index - 7] ?? 0) + s1) >>> 0;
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
      const s1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + (SHA256_K[index] ?? 0) + (schedule[index] ?? 0)) >>> 0;
      const s0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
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

  const digest = new Uint8Array(32);
  const digestView = new DataView(digest.buffer);
  for (let index = 0; index < 8; index += 1) {
    digestView.setUint32(index * 4, hash[index] ?? 0, false);
  }
  return digest;
}

/** 字符串按 UTF-8 编码后的 SHA-256 小写 hex（64 字符）。 */
export function syncSha256Hex(text: string): string {
  const digest = sha256Bytes(utf8Encode(text));
  let hex = "";
  for (const byte of digest) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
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
