import type { IpcResult } from "../errors/app.ts";
import type { ChunkingResult, ChunkingStatus } from "../chunk/chunking-result.ts";
import type {
  NormalizedParagraphSequence,
  ParseMetadata,
  StructureTree,
} from "../structure/index.ts";
import type { AppInfo } from "./app.ts";
import type {
  ChunkCancelInput,
  ChunkCancelResult,
  ChunkGetResultInput,
  ChunkGetStatsInput,
  ChunkGetStatsResult,
  ChunkGetStatusInput,
  ChunkListChunksInput,
  ChunkListChunksResult,
  ChunkProgressEvent,
  ChunkStartInput,
  ChunkStartResult,
} from "./chunk.ts";
import { EXPORT_IPC_CHANNELS } from "./export.ts";
import type { ExportPrintToPdfInput, ExportPrintToPdfResult } from "./export.ts";
import { SOURCE_IPC_CHANNELS } from "./source.ts";
import type { SourceLocateInput, SourceLocateResult } from "./source.ts";
import { ALL_IPC_CHANNEL_NAMES } from "./structure.ts";
import type {
  ChangeLevelInput,
  CorrectionResult,
  DeleteHeaderFooterInput,
  DeletePreviewResult,
  DiscardCandidateInput,
  DiscardCandidateResult,
  ExportJsonInput,
  ExportJsonResult,
  GetHeaderFooterCandidatesInput,
  GetMetadataInput,
  GetParagraphsInput,
  GetTreeInput,
  ImportInput,
  ImportResult,
  ListCorrectionsInput,
  ListCorrectionsResult,
  ListHeaderFooterCandidatesResult,
  ListVersionsInput,
  ListVersionsResult,
  MergeNodesInput,
  ParseCancelInput,
  ParseCancelResult,
  ParseProgressEvent,
  ParseStartInput,
  ParseStartResult,
  PickFileResult,
  PreviewDeleteInput,
  PreviewSourceInput,
  PreviewSourceResult,
  RevertInput,
  RevertResult,
} from "./structure.ts";
import { SYNC_IPC_CHANNELS } from "./sync.ts";
import type {
  SyncGetStateResult,
  SyncGetVersionStatusInput,
  SyncGetVersionStatusResult,
  SyncSetEnabledInput,
  SyncSetEnabledResult,
} from "./sync.ts";
import { WORKSPACE_IPC_CHANNELS } from "./workspace.ts";
import type {
  CourseCreateInput,
  CourseCreateResult,
  CourseListResult,
  HandoutGetVersionInput,
  HandoutGetVersionResult,
  HandoutListInput,
  HandoutListResult,
} from "./workspace.ts";

export * from "./app.ts";
export * from "./chunk.ts";
export * from "./export.ts";
export * from "./result.ts";
export * from "./source.ts";
export * from "./structure.ts";
export * from "./sync.ts";
export * from "./workspace.ts";

/**
 * 全部受控 IPC 通道名（FOMA-30 模块 1 + FOMA-31 `chunk:*` + FOMA-33 前端新增），
 * 供 preload 白名单与主进程注册复用。既有 `app:info` 包含在内；不包含已作废的 `handout:create`。
 */
export const ALL_CONTROLLED_IPC_CHANNEL_NAMES = [
  ...ALL_IPC_CHANNEL_NAMES,
  ...Object.values(WORKSPACE_IPC_CHANNELS),
  ...Object.values(SYNC_IPC_CHANNELS),
  ...Object.values(SOURCE_IPC_CHANNELS),
  ...Object.values(EXPORT_IPC_CHANNELS),
] as const;

/**
 * `window.desktopAPI` 聚合类型（preload 实现的公开契约，`@handout/contracts/ipc` 导出）：
 * 聚合 FOMA-30 方法（`getAppInfo`、`handout.*`（含 `listVersions`）、`parse.*`、`structure.*`）、
 * FOMA-31 方法（`chunk.*`）与本计划方法（`course.*`、`handout.list` / `handout.getVersion`、
 * `sync.*`、`source.locate`、`export.printToPdf`）。
 * 除既有的 `getAppInfo`（非 `IpcResult`，保持兼容）外，所有通道统一返回 `IpcResult<T>`（`{ ok: true, data }` 或 `{ ok: false, error: AppError }`）。
 */
export interface DesktopApi {
  getAppInfo(): Promise<AppInfo>;
  handout: {
    pickFile(): Promise<IpcResult<PickFileResult>>;
    import(input: ImportInput): Promise<IpcResult<ImportResult>>;
    discardCandidate(input: DiscardCandidateInput): Promise<IpcResult<DiscardCandidateResult>>;
    listVersions(input?: ListVersionsInput): Promise<IpcResult<ListVersionsResult>>;
    list(input: HandoutListInput): Promise<IpcResult<HandoutListResult>>;
    getVersion(input: HandoutGetVersionInput): Promise<IpcResult<HandoutGetVersionResult>>;
  };
  parse: {
    start(input: ParseStartInput): Promise<IpcResult<ParseStartResult>>;
    cancel(input: ParseCancelInput): Promise<IpcResult<ParseCancelResult>>;
    onProgress(callback: (event: ParseProgressEvent) => void): () => void;
  };
  structure: {
    getTree(input: GetTreeInput): Promise<IpcResult<StructureTree>>;
    getParagraphs(input: GetParagraphsInput): Promise<IpcResult<NormalizedParagraphSequence>>;
    getMetadata(input: GetMetadataInput): Promise<IpcResult<ParseMetadata>>;
    changeLevel(input: ChangeLevelInput): Promise<IpcResult<CorrectionResult>>;
    mergeNodes(input: MergeNodesInput): Promise<IpcResult<CorrectionResult>>;
    previewDelete(input: PreviewDeleteInput): Promise<IpcResult<DeletePreviewResult>>;
    deleteHeaderFooter(input: DeleteHeaderFooterInput): Promise<IpcResult<CorrectionResult>>;
    listCorrections(input: ListCorrectionsInput): Promise<IpcResult<ListCorrectionsResult>>;
    revert(input: RevertInput): Promise<IpcResult<RevertResult>>;
    getHeaderFooterCandidates(
      input: GetHeaderFooterCandidatesInput,
    ): Promise<IpcResult<ListHeaderFooterCandidatesResult>>;
    exportJson(input: ExportJsonInput): Promise<IpcResult<ExportJsonResult>>;
    previewSource(input: PreviewSourceInput): Promise<IpcResult<PreviewSourceResult>>;
  };
  chunk: {
    start(input: ChunkStartInput): Promise<IpcResult<ChunkStartResult>>;
    cancel(input: ChunkCancelInput): Promise<IpcResult<ChunkCancelResult>>;
    onProgress(callback: (event: ChunkProgressEvent) => void): () => void;
    getResult(input: ChunkGetResultInput): Promise<IpcResult<ChunkingResult>>;
    getStatus(input: ChunkGetStatusInput): Promise<IpcResult<ChunkingStatus>>;
    listChunks(input: ChunkListChunksInput): Promise<IpcResult<ChunkListChunksResult>>;
    getStats(input: ChunkGetStatsInput): Promise<IpcResult<ChunkGetStatsResult>>;
  };
  course: {
    list(): Promise<IpcResult<CourseListResult>>;
    create(input: CourseCreateInput): Promise<IpcResult<CourseCreateResult>>;
  };
  sync: {
    getState(): Promise<IpcResult<SyncGetStateResult>>;
    setEnabled(input: SyncSetEnabledInput): Promise<IpcResult<SyncSetEnabledResult>>;
    getVersionStatus(
      input: SyncGetVersionStatusInput,
    ): Promise<IpcResult<SyncGetVersionStatusResult>>;
  };
  source: {
    locate(input: SourceLocateInput): Promise<IpcResult<SourceLocateResult>>;
  };
  export: {
    printToPdf(input: ExportPrintToPdfInput): Promise<IpcResult<ExportPrintToPdfResult>>;
  };
}
