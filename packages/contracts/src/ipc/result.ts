/**
 * 兼容出口：`IpcResult<T>` 与 `ipcResultSchema` 的唯一实现位于 `errors/app.ts`（单一 `AppError`）。
 * 保留本文件仅为 FOMA-30 既有引用路径稳定，不在此重复定义。
 */
export { ipcResultSchema, type IpcResult } from "../errors/app.ts";
