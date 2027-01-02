import {
  deletePreviewResultSchema,
  listHeaderFooterCandidatesResultSchema,
} from "@handout/contracts/ipc";
import type {
  DeletePreviewResult,
  GetHeaderFooterCandidatesInput,
  GetMetadataInput,
  GetParagraphsInput,
  GetTreeInput,
  ListHeaderFooterCandidatesResult,
  PreviewDeleteInput,
} from "@handout/contracts/ipc";
import { listHeaderFooterCandidates, previewDeleteStructure } from "@handout/deterministic";
import type { NormalizedParagraphSequence, ParseMetadata, StructureTree } from "@handout/contracts";

import { raiseAppError } from "../errors.ts";
import type { WorkspaceStore } from "../workspace/workspace-store.ts";

export class StructureService {
  private readonly store: WorkspaceStore;

  constructor(options: { store: WorkspaceStore }) {
    this.store = options.store;
  }

  async requireSucceededMeta(handoutVersionId: string): Promise<ParseMetadata> {
    const meta = await this.store.readMeta(handoutVersionId);
    if (meta.versionStatus === "parsing") {
      raiseAppError({ code: "PARSE_IN_PROGRESS", guidance: "请等待解析完成后再查看结构" });
    }
    if (meta.versionStatus !== "succeeded" || meta.structureVersion === null) {
      raiseAppError({ code: "VERSION_NOT_PARSED", guidance: "请先解析该讲义版本" });
    }
    return meta;
  }

  async getMetadata(input: GetMetadataInput): Promise<ParseMetadata> {
    return this.store.readMeta(input.handoutVersionId);
  }

  async getTree(input: GetTreeInput): Promise<StructureTree> {
    await this.requireSucceededMeta(input.handoutVersionId);
    return this.store.readTree(input.handoutVersionId);
  }

  async getParagraphs(input: GetParagraphsInput): Promise<NormalizedParagraphSequence> {
    await this.requireSucceededMeta(input.handoutVersionId);
    return this.store.readSequence(input.handoutVersionId);
  }

  async previewDelete(input: PreviewDeleteInput): Promise<DeletePreviewResult> {
    await this.requireSucceededMeta(input.handoutVersionId);
    const sequence = await this.store.readSequence(input.handoutVersionId);
    const result = previewDeleteStructure({
      sequence,
      mode: input.mode,
      ...(input.nodeIds !== undefined ? { nodeIds: input.nodeIds } : {}),
    });
    return deletePreviewResultSchema.parse(result);
  }

  async getHeaderFooterCandidates(
    input: GetHeaderFooterCandidatesInput,
  ): Promise<ListHeaderFooterCandidatesResult> {
    await this.requireSucceededMeta(input.handoutVersionId);
    const sequence = await this.store.readSequence(input.handoutVersionId);
    const result = listHeaderFooterCandidates({ sequence });
    return listHeaderFooterCandidatesResultSchema.parse(result);
  }
}
