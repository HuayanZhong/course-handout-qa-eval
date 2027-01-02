/**
 * Electron `utilityProcess` 是 Node.js 运行时，但 `process.type === "utility"`；
 * `pdfjs-dist@6.5.438` 在 Electron 非 browser 进程中把 `isNodeJS` 判定为 false，
 * 从而禁用 `NodeBinaryDataFactory`（预定义 CMap / 标准字体不再走本地 fs 读取）。
 * 本模块必须在 pdfjs 模块求值前执行：移除 `process.type`，让 utility 进程走 Node 代码路径。
 * 仅作用于 Electron utility 进程（`process.versions.electron` 存在且 `process.type !== "browser"`）；
 * 主进程（`type === "browser"`）与普通 Node 不受影响。
 */
interface ProcessWithElectronType {
  type?: unknown;
  versions?: { electron?: string };
}

const processLike = process as unknown as ProcessWithElectronType;
if (
  typeof processLike.type === "string" &&
  processLike.type !== "browser" &&
  typeof processLike.versions?.electron === "string"
) {
  try {
    delete processLike.type;
  } catch {
    // 属性不可删除时尝试覆写为 undefined。
  }
  if (processLike.type !== undefined) {
    try {
      Object.defineProperty(processLike, "type", {
        value: undefined,
        configurable: true,
        writable: true,
      });
    } catch {
      // 无法调整时保持原状。
    }
  }
}
