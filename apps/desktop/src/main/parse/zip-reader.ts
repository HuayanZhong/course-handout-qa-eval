import zlib from "node:zlib";

/**
 * 最小 ZIP 读取器（仅用于读取 PPTX 内各幻灯片 XML；支持 stored / deflate）。
 * 不引入额外依赖；失败抛出普通 Error，由调用方映射为 CORRUPTED_FILE。
 */

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const MAX_ZIP_ENTRY_BYTES = 32 * 1024 * 1024;

function findEocdOffset(buffer: Buffer): number {
  const minimum = Math.max(0, buffer.length - 65_557);
  for (let offset = buffer.length - 22; offset >= minimum; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) {
      return offset;
    }
  }
  throw new Error("zip end-of-central-directory not found");
}

export function readZipEntries(
  buffer: Buffer,
  include?: (name: string) => boolean,
): Map<string, Buffer> {
  if (buffer.length < 22) {
    throw new Error("zip buffer too small");
  }
  const eocdOffset = findEocdOffset(buffer);
  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const centralOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (entryCount === 0xffff || centralOffset === 0xffffffff) {
    throw new Error("zip64 is not supported");
  }
  if (centralOffset >= buffer.length) {
    throw new Error("zip central directory offset out of range");
  }
  const entries = new Map<string, Buffer>();
  let cursor = centralOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw new Error("zip central directory entry corrupted");
    }
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > buffer.length) {
      throw new Error("zip entry name out of range");
    }
    const name = buffer.subarray(nameStart, nameEnd).toString("utf8");
    cursor = nameEnd + extraLength + commentLength;
    // 仅对需要读取的条目做本地头 / 解压上限校验：媒体等大条目不影响幻灯片 XML 提取。
    if (include !== undefined && !include(name)) {
      continue;
    }
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) {
      throw new Error("zip local header corrupted");
    }
    if (uncompressedSize > MAX_ZIP_ENTRY_BYTES) {
      throw new Error("zip entry exceeds size limit");
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) {
      throw new Error("zip entry data out of range");
    }
    const compressed = buffer.subarray(dataStart, dataEnd);
    let content: Buffer;
    if (method === 0) {
      content = Buffer.from(compressed);
    } else if (method === 8) {
      content = zlib.inflateRawSync(compressed, { maxOutputLength: MAX_ZIP_ENTRY_BYTES });
    } else {
      throw new Error(`unsupported zip compression method ${String(method)}`);
    }
    if (uncompressedSize !== 0xffffffff && content.length !== uncompressedSize) {
      throw new Error("zip entry size mismatch");
    }
    entries.set(name, content);
  }
  return entries;
}
