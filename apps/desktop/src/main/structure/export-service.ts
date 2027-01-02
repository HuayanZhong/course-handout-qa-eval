import path from "node:path";

import { SCHEMA_VERSION } from "@handout/contracts";
import { structureExportBundleSchema } from "@handout/contracts/ipc";
import type { ExportJsonInput, ExportJsonResult } from "@handout/contracts/ipc";

import { AppErrorException, raiseAppError } from "../errors.ts";
import { NOOP_LOGGER } from "../observability/structured-logger.ts";
import type { StructuredLogger } from "../observability/structured-logger.ts";
import { writeJsonAtomic } from "../workspace/atomic-write.ts";
import type { WorkspaceStore } from "../workspace/workspace-store.ts";
import type { StructureService } from "./structure-service.ts";

export type SaveJsonDialog = (defaultFileName: string) => Promise<string | null>;

export interface ExportServiceOptions {
  store: WorkspaceStore;
  structureService: StructureService;
  saveJsonDialog: SaveJsonDialog;
  logger?: StructuredLogger;
  now?: () => string;
}

const EXPORT_FILE_NAME = "handout-structure-export.json";

export class ExportService {
  private readonly store: WorkspaceStore;
  private readonly structureService: StructureService;
  private readonly saveJsonDialog: SaveJsonDialog;
  private readonly logger: StructuredLogger;
  private readonly now: () => string;

  constructor(options: ExportServiceOptions) {
    this.store = options.store;
    this.structureService = options.structureService;
    this.saveJsonDialog = options.saveJsonDialog;
    this.logger = options.logger ?? NOOP_LOGGER;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  async exportJson(input: ExportJsonInput): Promise<ExportJsonResult> {
    const { meta, tree, sequence } = await this.store.runExclusive(async () => {
      const currentMeta = await this.structureService.requireSucceededMeta(input.handoutVersionId);
      const currentTree = await this.store.readTree(input.handoutVersionId);
      const currentSequence = await this.store.readSequence(input.handoutVersionId);
      return { meta: currentMeta, tree: currentTree, sequence: currentSequence };
    });
    const bundle = structureExportBundleSchema.parse({
      schemaVersion: SCHEMA_VERSION,
      exportKind: "structure_export",
      exportedAt: this.now(),
      tree,
      sequence,
      metadata: meta,
    });
    let target: string | null;
    try {
      target = await this.saveJsonDialog(EXPORT_FILE_NAME);
    } catch {
      raiseAppError({ code: "EXPORT_FAILED", guidance: "请重新选择保存位置后重试" });
    }
    if (target === null || target.trim().length === 0) {
      return { status: "cancelled" };
    }
    try {
      await writeJsonAtomic(target, bundle, { errorCode: "EXPORT_FAILED" });
    } catch (error) {
      if (error instanceof AppErrorException) {
        throw error;
      }
      raiseAppError({ code: "EXPORT_FAILED", guidance: "请检查保存位置权限后重试" });
    }
    this.logger.info("structure.exported", {
      handoutVersionId: input.handoutVersionId,
      status: "exported",
    });
    return { status: "exported", fileName: path.basename(target) };
  }
}
