import {
  SCHEMA_VERSION,
  parseMetadataSchema,
  structureChangeEventSchema,
} from "@handout/contracts";
import type {
  ChangeLevelInput,
  CorrectionResult,
  DeleteHeaderFooterInput,
  ListCorrectionsInput,
  ListCorrectionsResult,
  MergeNodesInput,
  RevertInput,
  RevertResult,
} from "@handout/contracts/ipc";
import {
  correctionResultSchema,
  listCorrectionsResultSchema,
  revertResultSchema,
} from "@handout/contracts/ipc";
import { applyCorrection } from "@handout/deterministic";
import type {
  CorrectionCommand,
  NormalizedParagraphSequence,
  StructureSnapshot,
  StructureTree,
} from "@handout/deterministic";
import type { ParseMetadata } from "@handout/contracts";

import { AppErrorException, createAppError, raiseAppError } from "../errors.ts";
import { NOOP_LOGGER } from "../observability/structured-logger.ts";
import type { StructuredLogger } from "../observability/structured-logger.ts";
import type { WorkspaceStore } from "../workspace/workspace-store.ts";
import type { StructureService } from "./structure-service.ts";

interface CorrectionState {
  meta: ParseMetadata;
  tree: StructureTree;
  sequence: NormalizedParagraphSequence;
  snapshot: StructureSnapshot;
}

export interface CorrectionServiceOptions {
  store: WorkspaceStore;
  structureService: StructureService;
  logger?: StructuredLogger;
  now?: () => string;
}

function mapCorrectionRejection(result: {
  code: "CORRECTION_REJECTED" | "NODE_NOT_FOUND";
  reasonCode: string;
  message: string;
}): never {
  if (result.code === "NODE_NOT_FOUND") {
    raiseAppError({
      code: "NODE_NOT_FOUND",
      message: result.message,
      detail: { reasonCode: "NODE_NOT_FOUND" },
    });
  }
  raiseAppError({
    code: "CORRECTION_REJECTED",
    message: result.message,
    detail: { reasonCode: result.reasonCode },
  });
}

export class CorrectionService {
  private readonly store: WorkspaceStore;
  private readonly structureService: StructureService;
  private readonly logger: StructuredLogger;
  private readonly now: () => string;

  constructor(options: CorrectionServiceOptions) {
    this.store = options.store;
    this.structureService = options.structureService;
    this.logger = options.logger ?? NOOP_LOGGER;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private async loadState(
    handoutVersionId: string,
    expectedStructureVersion: number,
  ): Promise<CorrectionState> {
    const meta = await this.structureService.requireSucceededMeta(handoutVersionId);
    if (meta.structureVersion !== expectedStructureVersion) {
      raiseAppError({
        code: "STALE_STRUCTURE_VERSION",
        guidance: "请刷新结构树后重试",
      });
    }
    const tree = await this.store.readTree(handoutVersionId);
    const sequence = await this.store.readSequence(handoutVersionId);
    const snapshot = await this.store.readSnapshot(handoutVersionId, expectedStructureVersion);
    return { meta, tree, sequence, snapshot };
  }

  private async applyWith(
    handoutVersionId: string,
    expectedStructureVersion: number,
    commandFactory: (state: CorrectionState) => CorrectionCommand | Promise<CorrectionCommand>,
  ): Promise<CorrectionResult> {
    return this.store.runExclusive(async () => {
      const state = await this.loadState(handoutVersionId, expectedStructureVersion);
      const identity = await this.store.getIdentity();
      const correctedAt = this.now();
      const command = await commandFactory(state);
      const result = applyCorrection({
        tree: state.tree,
        snapshot: state.snapshot,
        correction: command,
        correctedBy: { kind: "local", id: identity.localUserId },
        correctedAt,
      });
      if (!result.ok) {
        mapCorrectionRejection(result);
      }
      const afterVersion = result.tree.structureVersion;
      const newMeta = parseMetadataSchema.parse({
        ...state.meta,
        structureVersion: afterVersion,
        contentHash: result.contentHash,
        updatedAt: correctedAt,
      });
      const changeEvent = structureChangeEventSchema.parse({
        schemaVersion: SCHEMA_VERSION,
        handoutVersionId,
        reason: command.type === "revert_to_version" ? "revert" : "correction",
        structureVersion: afterVersion,
        previousStructureVersion:
          command.type === "revert_to_version"
            ? state.meta.structureVersion
            : result.correction.beforeStructureVersion,
        contentHash: result.contentHash,
        occurredAt: correctedAt,
      });
      try {
        await this.store.commitCorrection({
          meta: newMeta,
          beforeSnapshot: state.snapshot,
          tree: result.tree,
          sequence: result.sequence,
          snapshot: result.snapshot,
          correction: result.correction,
          changeEvent,
        });
      } catch (error) {
        if (error instanceof AppErrorException) {
          throw error;
        }
        throw new AppErrorException(
          createAppError({
            code: "WORKSPACE_ACCESS_DENIED",
            message: "工作区写入失败",
            guidance: "请检查磁盘空间与文件占用后重试",
          }),
        );
      }
      this.logger.info("structure.correction_committed", {
        handoutVersionId,
        status: "succeeded",
        ...(command.type === "change_level" ? { nodeId: command.nodeId } : {}),
      });
      const correctionResult: CorrectionResult = {
        schemaVersion: SCHEMA_VERSION,
        handoutVersionId,
        structureVersion: afterVersion,
        tree: result.tree,
        sequence: result.sequence,
        correction: result.correction,
      };
      return correctionResultSchema.parse(correctionResult);
    });
  }

  async changeLevel(input: ChangeLevelInput): Promise<CorrectionResult> {
    return this.applyWith(input.handoutVersionId, input.expectedStructureVersion, () => ({
      type: "change_level",
      nodeId: input.nodeId,
      action: input.action,
      ...(input.newParentId !== undefined ? { newParentId: input.newParentId } : {}),
      ...(input.insertIndex !== undefined ? { insertIndex: input.insertIndex } : {}),
    }));
  }

  async mergeNodes(input: MergeNodesInput): Promise<CorrectionResult> {
    return this.applyWith(input.handoutVersionId, input.expectedStructureVersion, () => ({
      type: "merge_nodes",
      nodeIds: input.nodeIds,
    }));
  }

  async deleteHeaderFooter(input: DeleteHeaderFooterInput): Promise<CorrectionResult> {
    return this.applyWith(input.handoutVersionId, input.expectedStructureVersion, () => ({
      type: "delete_header_footer",
      mode: input.mode,
      ...(input.nodeIds !== undefined ? { nodeIds: input.nodeIds } : {}),
    }));
  }

  async revert(input: RevertInput): Promise<RevertResult> {
    const result = await this.applyWith(
      input.handoutVersionId,
      input.expectedStructureVersion,
      async (state) => {
        const current = state.meta.structureVersion;
        if (
          current === null ||
          input.targetStructureVersion < 1 ||
          input.targetStructureVersion >= current
        ) {
          raiseAppError({
            code: "CORRECTION_REJECTED",
            message: "回退目标版本不合法",
            detail: { reasonCode: "REVERT_TARGET_INVALID" },
          });
        }
        let targetSnapshot: StructureSnapshot;
        try {
          targetSnapshot = await this.store.readSnapshot(
            input.handoutVersionId,
            input.targetStructureVersion,
          );
        } catch {
          raiseAppError({
            code: "CORRECTION_REJECTED",
            message: "回退目标版本快照不存在",
            detail: { reasonCode: "REVERT_TARGET_INVALID" },
          });
        }
        return {
          type: "revert_to_version",
          targetStructureVersion: input.targetStructureVersion,
          targetSnapshot,
        };
      },
    );
    return revertResultSchema.parse(result);
  }

  async listCorrections(input: ListCorrectionsInput): Promise<ListCorrectionsResult> {
    const meta = await this.store.readMeta(input.handoutVersionId);
    const records =
      meta.versionStatus === "succeeded" && meta.structureVersion !== null
        ? await this.store.readCommittedCorrections(input.handoutVersionId)
        : [];
    return listCorrectionsResultSchema.parse({
      schemaVersion: SCHEMA_VERSION,
      handoutVersionId: input.handoutVersionId,
      records,
    });
  }
}
