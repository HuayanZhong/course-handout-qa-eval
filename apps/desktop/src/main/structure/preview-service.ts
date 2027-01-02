import { SCHEMA_VERSION } from "@handout/contracts";
import { previewSourceResultSchema } from "@handout/contracts/ipc";
import type { PreviewSourceInput, PreviewSourceResult } from "@handout/contracts/ipc";

import { raiseAppError } from "../errors.ts";
import { NOOP_LOGGER } from "../observability/structured-logger.ts";
import type { StructuredLogger } from "../observability/structured-logger.ts";
import { pathExists } from "../workspace/atomic-write.ts";
import type { WorkspaceStore } from "../workspace/workspace-store.ts";
import type { StructureService } from "./structure-service.ts";

export type OpenPathHandler = (filePath: string) => Promise<string>;

export interface PreviewServiceOptions {
  store: WorkspaceStore;
  structureService: StructureService;
  openPath: OpenPathHandler;
  logger?: StructuredLogger;
}

const DOCX_DEGRADED_NOTICE =
  "DOCX 采用确定性逻辑分页，无法映射到 Word 物理页码，仅可展示逻辑页范围";

export class PreviewService {
  private readonly store: WorkspaceStore;
  private readonly structureService: StructureService;
  private readonly openPath: OpenPathHandler;
  private readonly logger: StructuredLogger;

  constructor(options: PreviewServiceOptions) {
    this.store = options.store;
    this.structureService = options.structureService;
    this.openPath = options.openPath;
    this.logger = options.logger ?? NOOP_LOGGER;
  }

  async previewSource(input: PreviewSourceInput): Promise<PreviewSourceResult> {
    const { meta, tree } = await this.store.runExclusive(async () => {
      const currentMeta = await this.structureService.requireSucceededMeta(input.handoutVersionId);
      const currentTree = await this.store.readTree(input.handoutVersionId);
      return { meta: currentMeta, tree: currentTree };
    });
    const node = tree.nodes.find((item) => item.nodeId === input.nodeId);
    if (node === undefined) {
      raiseAppError({ code: "NODE_NOT_FOUND", guidance: "请刷新结构树后重试" });
    }
    const sourcePath = this.store.paths.sourceFile(input.handoutVersionId, meta.format);
    if (!(await pathExists(sourcePath))) {
      raiseAppError({
        code: "SOURCE_FILE_NOT_FOUND",
        guidance: "本地讲义原件不存在，无法打开原文定位",
      });
    }
    let openError: string;
    try {
      openError = await this.openPath(sourcePath);
    } catch {
      openError = "open failed";
    }
    if (typeof openError !== "string" || openError.length > 0) {
      raiseAppError({
        code: "IPC_INTERNAL_ERROR",
        message: "无法打开本地讲义原件",
        guidance: "请检查系统默认打开方式后重试",
      });
    }
    const pageIndexKind = meta.pageIndexKind ?? tree.pageIndexKind;
    const degraded = pageIndexKind === "docx_logical_page";
    const status = degraded ? "opened_degraded" : "opened";
    const result: PreviewSourceResult = {
      schemaVersion: SCHEMA_VERSION,
      handoutVersionId: input.handoutVersionId,
      nodeId: input.nodeId,
      status,
      pageIndexKind,
      pageStart: node.pageStart,
      pageEnd: node.pageEnd,
      degraded,
      notice: degraded ? DOCX_DEGRADED_NOTICE : null,
    };
    this.logger.info("structure.source_previewed", {
      handoutVersionId: input.handoutVersionId,
      nodeId: input.nodeId,
      status,
    });
    return previewSourceResultSchema.parse(result);
  }
}
