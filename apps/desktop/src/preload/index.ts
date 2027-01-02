import { contextBridge, ipcRenderer } from "electron";

import type { IpcResult } from "@handout/contracts/ipc";
import {
  normalizedParagraphSequenceSchema,
  parseMetadataSchema,
  structureTreeSchema,
} from "@handout/contracts";
import type { NormalizedParagraphSequence, ParseMetadata, StructureTree } from "@handout/contracts";
import {
  HANDOUT_IPC_CHANNELS,
  IPC_CHANNELS,
  appInfoSchema,
  changeLevelInputSchema,
  correctionResultSchema,
  deleteHeaderFooterInputSchema,
  deletePreviewResultSchema,
  discardCandidateInputSchema,
  discardCandidateResultSchema,
  exportJsonInputSchema,
  exportJsonResultSchema,
  getHeaderFooterCandidatesInputSchema,
  getMetadataInputSchema,
  getParagraphsInputSchema,
  getTreeInputSchema,
  importInputSchema,
  importResultSchema,
  ipcResultSchema,
  listCorrectionsInputSchema,
  listCorrectionsResultSchema,
  listHeaderFooterCandidatesResultSchema,
  listVersionsInputSchema,
  listVersionsResultSchema,
  mergeNodesInputSchema,
  parseCancelInputSchema,
  parseCancelResultSchema,
  parseProgressEventSchema,
  parseStartInputSchema,
  parseStartResultSchema,
  pickFileResultSchema,
  previewDeleteInputSchema,
  previewSourceInputSchema,
  previewSourceResultSchema,
  revertInputSchema,
  revertResultSchema,
} from "@handout/contracts/ipc";
import type {
  AppInfo,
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
} from "@handout/contracts/ipc";

/**
 * Preload 受控桥：只暴露白名单领域方法（`handout.*` / `parse.*` / `structure.*` + `getAppInfo`），
 * 入参先按 schema 校验、出参按 `IpcResult<T>` 校验后原样透传；不暴露 raw ipcRenderer / fs / 任意路径。
 */
const desktopAPI = {
  async getAppInfo(): Promise<AppInfo> {
    const raw: unknown = await ipcRenderer.invoke(IPC_CHANNELS.appInfo);
    return appInfoSchema.parse(raw);
  },
  handout: {
    async pickFile(): Promise<IpcResult<PickFileResult>> {
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.pickFile);
      return ipcResultSchema(pickFileResultSchema).parse(raw) as IpcResult<PickFileResult>;
    },
    async import(input: ImportInput): Promise<IpcResult<ImportResult>> {
      const parsed = importInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.import, parsed);
      return ipcResultSchema(importResultSchema).parse(raw) as IpcResult<ImportResult>;
    },
    async discardCandidate(
      input: DiscardCandidateInput,
    ): Promise<IpcResult<DiscardCandidateResult>> {
      const parsed = discardCandidateInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.discardCandidate, parsed);
      return ipcResultSchema(discardCandidateResultSchema).parse(
        raw,
      ) as IpcResult<DiscardCandidateResult>;
    },
    async listVersions(input?: ListVersionsInput): Promise<IpcResult<ListVersionsResult>> {
      const parsed = listVersionsInputSchema.parse(input ?? {});
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.listVersions, parsed);
      return ipcResultSchema(listVersionsResultSchema).parse(raw) as IpcResult<ListVersionsResult>;
    },
  },
  parse: {
    async start(input: ParseStartInput): Promise<IpcResult<ParseStartResult>> {
      const parsed = parseStartInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.parseStart, parsed);
      return ipcResultSchema(parseStartResultSchema).parse(raw) as IpcResult<ParseStartResult>;
    },
    async cancel(input: ParseCancelInput): Promise<IpcResult<ParseCancelResult>> {
      const parsed = parseCancelInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.parseCancel, parsed);
      return ipcResultSchema(parseCancelResultSchema).parse(raw) as IpcResult<ParseCancelResult>;
    },
    onProgress(callback: (event: ParseProgressEvent) => void): () => void {
      if (typeof callback !== "function") {
        throw new TypeError("parse.onProgress requires a callback function");
      }
      const listener = (_event: unknown, payload: unknown): void => {
        const parsed = parseProgressEventSchema.safeParse(payload);
        if (parsed.success) {
          callback(parsed.data);
        }
      };
      ipcRenderer.on(HANDOUT_IPC_CHANNELS.parseProgress, listener);
      let active = true;
      return () => {
        if (!active) {
          return;
        }
        active = false;
        ipcRenderer.removeListener(HANDOUT_IPC_CHANNELS.parseProgress, listener);
      };
    },
  },
  structure: {
    async getTree(input: GetTreeInput): Promise<IpcResult<StructureTree>> {
      const parsed = getTreeInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.getTree, parsed);
      return ipcResultSchema(structureTreeSchema).parse(raw) as IpcResult<StructureTree>;
    },
    async getParagraphs(
      input: GetParagraphsInput,
    ): Promise<IpcResult<NormalizedParagraphSequence>> {
      const parsed = getParagraphsInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.getParagraphs, parsed);
      return ipcResultSchema(normalizedParagraphSequenceSchema).parse(
        raw,
      ) as IpcResult<NormalizedParagraphSequence>;
    },
    async getMetadata(input: GetMetadataInput): Promise<IpcResult<ParseMetadata>> {
      const parsed = getMetadataInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.getMetadata, parsed);
      return ipcResultSchema(parseMetadataSchema).parse(raw) as IpcResult<ParseMetadata>;
    },
    async changeLevel(input: ChangeLevelInput): Promise<IpcResult<CorrectionResult>> {
      const parsed = changeLevelInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.changeLevel, parsed);
      return ipcResultSchema(correctionResultSchema).parse(raw) as IpcResult<CorrectionResult>;
    },
    async mergeNodes(input: MergeNodesInput): Promise<IpcResult<CorrectionResult>> {
      const parsed = mergeNodesInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.mergeNodes, parsed);
      return ipcResultSchema(correctionResultSchema).parse(raw) as IpcResult<CorrectionResult>;
    },
    async previewDelete(input: PreviewDeleteInput): Promise<IpcResult<DeletePreviewResult>> {
      const parsed = previewDeleteInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.previewDelete, parsed);
      return ipcResultSchema(deletePreviewResultSchema).parse(
        raw,
      ) as IpcResult<DeletePreviewResult>;
    },
    async deleteHeaderFooter(input: DeleteHeaderFooterInput): Promise<IpcResult<CorrectionResult>> {
      const parsed = deleteHeaderFooterInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(
        HANDOUT_IPC_CHANNELS.deleteHeaderFooter,
        parsed,
      );
      return ipcResultSchema(correctionResultSchema).parse(raw) as IpcResult<CorrectionResult>;
    },
    async listCorrections(input: ListCorrectionsInput): Promise<IpcResult<ListCorrectionsResult>> {
      const parsed = listCorrectionsInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.listCorrections, parsed);
      return ipcResultSchema(listCorrectionsResultSchema).parse(
        raw,
      ) as IpcResult<ListCorrectionsResult>;
    },
    async revert(input: RevertInput): Promise<IpcResult<RevertResult>> {
      const parsed = revertInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.revert, parsed);
      return ipcResultSchema(revertResultSchema).parse(raw) as IpcResult<RevertResult>;
    },
    async getHeaderFooterCandidates(
      input: GetHeaderFooterCandidatesInput,
    ): Promise<IpcResult<ListHeaderFooterCandidatesResult>> {
      const parsed = getHeaderFooterCandidatesInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(
        HANDOUT_IPC_CHANNELS.getHeaderFooterCandidates,
        parsed,
      );
      return ipcResultSchema(listHeaderFooterCandidatesResultSchema).parse(
        raw,
      ) as IpcResult<ListHeaderFooterCandidatesResult>;
    },
    async exportJson(input: ExportJsonInput): Promise<IpcResult<ExportJsonResult>> {
      const parsed = exportJsonInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.exportJson, parsed);
      return ipcResultSchema(exportJsonResultSchema).parse(raw) as IpcResult<ExportJsonResult>;
    },
    async previewSource(input: PreviewSourceInput): Promise<IpcResult<PreviewSourceResult>> {
      const parsed = previewSourceInputSchema.parse(input);
      const raw: unknown = await ipcRenderer.invoke(HANDOUT_IPC_CHANNELS.previewSource, parsed);
      return ipcResultSchema(previewSourceResultSchema).parse(
        raw,
      ) as IpcResult<PreviewSourceResult>;
    },
  },
} as const;

contextBridge.exposeInMainWorld("desktopAPI", desktopAPI);
