import { resolveDesktopConfig } from "./config.ts";
import type { DesktopConfig, DesktopConfigOverrides } from "./config.ts";
import type { PickFileDialog } from "./import/import-service.ts";
import { ImportService } from "./import/import-service.ts";
import { createStructuredLogger } from "./observability/structured-logger.ts";
import type { StructuredLogger } from "./observability/structured-logger.ts";
import { InProcessParseExecutor } from "./parse/worker-host.ts";
import type { ParseExecutor } from "./parse/worker-host.ts";
import { ParseService } from "./parse/parse-service.ts";
import type { ParseProgressEmitter } from "./parse/parse-service.ts";
import { CorrectionService } from "./structure/correction-service.ts";
import { ExportService } from "./structure/export-service.ts";
import type { SaveJsonDialog } from "./structure/export-service.ts";
import { PreviewService } from "./structure/preview-service.ts";
import type { OpenPathHandler } from "./structure/preview-service.ts";
import { StructureService } from "./structure/structure-service.ts";
import type { WorkspaceHooks, WorkspaceStoreOptions } from "./workspace/workspace-store.ts";
import { WorkspaceStore } from "./workspace/workspace-store.ts";

export interface DesktopRuntimeOptions {
  workspaceRoot: string;
  configOverrides?: DesktopConfigOverrides;
  logger?: StructuredLogger;
  now?: () => string;
  hooks?: WorkspaceHooks;
  pickFileDialog: PickFileDialog;
  saveJsonDialog: SaveJsonDialog;
  openPath: OpenPathHandler;
  executor?: ParseExecutor;
  emitProgress?: ParseProgressEmitter;
}

export class DesktopRuntime {
  readonly config: DesktopConfig;
  readonly logger: StructuredLogger;
  readonly store: WorkspaceStore;
  readonly importService: ImportService;
  readonly structureService: StructureService;
  readonly parseService: ParseService;
  readonly correctionService: CorrectionService;
  readonly exportService: ExportService;
  readonly previewService: PreviewService;
  private readonly readyPromise: Promise<void>;

  constructor(options: DesktopRuntimeOptions) {
    this.config = resolveDesktopConfig(options.workspaceRoot, options.configOverrides ?? {});
    this.logger = options.logger ?? createStructuredLogger();
    const storeOptions: WorkspaceStoreOptions = {
      root: this.config.workspaceRoot,
      logger: this.logger,
      ...(options.now !== undefined ? { now: options.now } : {}),
      ...(options.hooks !== undefined ? { hooks: options.hooks } : {}),
    };
    this.store = new WorkspaceStore(storeOptions);
    this.readyPromise = this.store.init();

    this.importService = new ImportService({
      store: this.store,
      config: this.config,
      pickFileDialog: options.pickFileDialog,
      logger: this.logger,
      ...(options.now !== undefined ? { now: options.now } : {}),
    });
    this.structureService = new StructureService({ store: this.store });
    this.correctionService = new CorrectionService({
      store: this.store,
      structureService: this.structureService,
      logger: this.logger,
      ...(options.now !== undefined ? { now: options.now } : {}),
    });
    this.parseService = new ParseService({
      store: this.store,
      config: this.config,
      executor: options.executor ?? new InProcessParseExecutor(),
      logger: this.logger,
      ...(options.now !== undefined ? { now: options.now } : {}),
      ...(options.emitProgress !== undefined ? { emitProgress: options.emitProgress } : {}),
    });
    this.exportService = new ExportService({
      store: this.store,
      structureService: this.structureService,
      saveJsonDialog: options.saveJsonDialog,
      logger: this.logger,
      ...(options.now !== undefined ? { now: options.now } : {}),
    });
    this.previewService = new PreviewService({
      store: this.store,
      structureService: this.structureService,
      openPath: options.openPath,
      logger: this.logger,
    });
  }

  async ensureReady(): Promise<void> {
    await this.readyPromise;
  }

  setProgressEmitter(emitter: ParseProgressEmitter): void {
    this.parseService.setProgressEmitter(emitter);
  }
}

export function createDesktopRuntime(options: DesktopRuntimeOptions): DesktopRuntime {
  return new DesktopRuntime(options);
}
