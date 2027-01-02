import { app, ipcMain } from "electron";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

import {
  normalizedParagraphSequenceSchema,
  parseMetadataSchema,
  structureTreeSchema,
} from "@handout/contracts";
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
  listCorrectionsInputSchema,
  listCorrectionsResultSchema,
  listHeaderFooterCandidatesResultSchema,
  listVersionsInputSchema,
  listVersionsResultSchema,
  mergeNodesInputSchema,
  parseCancelInputSchema,
  parseCancelResultSchema,
  parseStartInputSchema,
  parseStartResultSchema,
  pickFileInputSchema,
  pickFileResultSchema,
  previewDeleteInputSchema,
  previewSourceInputSchema,
  previewSourceResultSchema,
  revertInputSchema,
  revertResultSchema,
} from "@handout/contracts/ipc";

import type { DesktopRuntime } from "../runtime.ts";
import { registerControlledHandler } from "./controlled-handler.ts";
import { IPC_UNTRUSTED_SOURCE_ERROR, isTrustedIpcSender } from "./trust.ts";

export { IPC_UNTRUSTED_SOURCE_ERROR, isTrustedIpcSender } from "./trust.ts";

/**
 * 受控 IPC 注册：
 * - `app:info` 保持既有兼容语义（非 `IpcResult` 信封）；
 * - `handout:*` / `parse:*` / `structure:*` 全部返回 `IpcResult<T>`，仅响应主窗口主 frame；
 * - 未注入 runtime 时仅注册 `app:info`（兼容既有脚手架测试）。
 */
export function registerIpcHandlers(
  getMainWindow: () => BrowserWindow | null,
  runtime?: DesktopRuntime,
): void {
  ipcMain.handle(IPC_CHANNELS.appInfo, (event: IpcMainInvokeEvent) => {
    if (!isTrustedIpcSender(event, getMainWindow())) {
      throw new Error(IPC_UNTRUSTED_SOURCE_ERROR);
    }
    return appInfoSchema.parse({
      name: app.getName(),
      version: app.getVersion(),
    });
  });

  if (runtime === undefined) {
    return;
  }

  const logger = runtime.logger;
  const ready = async (): Promise<void> => {
    await runtime.ensureReady();
  };

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.pickFile,
    inputSchema: pickFileInputSchema,
    outputSchema: pickFileResultSchema,
    getMainWindow,
    logger,
    handler: async () => {
      await ready();
      return runtime.importService.pickFile();
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.import,
    inputSchema: importInputSchema,
    outputSchema: importResultSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.importService.importCandidate(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.discardCandidate,
    inputSchema: discardCandidateInputSchema,
    outputSchema: discardCandidateResultSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.importService.discardCandidate(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.listVersions,
    inputSchema: listVersionsInputSchema,
    outputSchema: listVersionsResultSchema,
    undefinedInputReplacement: {},
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.importService.listVersions(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.parseStart,
    inputSchema: parseStartInputSchema,
    outputSchema: parseStartResultSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.parseService.startParse(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.parseCancel,
    inputSchema: parseCancelInputSchema,
    outputSchema: parseCancelResultSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.parseService.cancelParse(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.getTree,
    inputSchema: getTreeInputSchema,
    outputSchema: structureTreeSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.structureService.getTree(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.getParagraphs,
    inputSchema: getParagraphsInputSchema,
    outputSchema: normalizedParagraphSequenceSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.structureService.getParagraphs(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.getMetadata,
    inputSchema: getMetadataInputSchema,
    outputSchema: parseMetadataSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.structureService.getMetadata(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.changeLevel,
    inputSchema: changeLevelInputSchema,
    outputSchema: correctionResultSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.correctionService.changeLevel(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.mergeNodes,
    inputSchema: mergeNodesInputSchema,
    outputSchema: correctionResultSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.correctionService.mergeNodes(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.previewDelete,
    inputSchema: previewDeleteInputSchema,
    outputSchema: deletePreviewResultSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.structureService.previewDelete(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.deleteHeaderFooter,
    inputSchema: deleteHeaderFooterInputSchema,
    outputSchema: correctionResultSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.correctionService.deleteHeaderFooter(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.listCorrections,
    inputSchema: listCorrectionsInputSchema,
    outputSchema: listCorrectionsResultSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.correctionService.listCorrections(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.revert,
    inputSchema: revertInputSchema,
    outputSchema: revertResultSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.correctionService.revert(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.getHeaderFooterCandidates,
    inputSchema: getHeaderFooterCandidatesInputSchema,
    outputSchema: listHeaderFooterCandidatesResultSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.structureService.getHeaderFooterCandidates(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.exportJson,
    inputSchema: exportJsonInputSchema,
    outputSchema: exportJsonResultSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.exportService.exportJson(input);
    },
  });

  registerControlledHandler({
    channel: HANDOUT_IPC_CHANNELS.previewSource,
    inputSchema: previewSourceInputSchema,
    outputSchema: previewSourceResultSchema,
    getMainWindow,
    logger,
    handler: async (input) => {
      await ready();
      return runtime.previewService.previewSource(input);
    },
  });
}
