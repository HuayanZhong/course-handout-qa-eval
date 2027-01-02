import { throwAppError } from "./app-error";
import { isRendererFixtureMode } from "./fixture-gate";
import { createFixtureCloudAdapter } from "./fixtures/fixture-cloud-adapter";
import { createFixtureDesktopAdapter } from "./fixtures/fixture-desktop-adapter";
import type { CloudAdapter, DesktopAdapter } from "./types";

/**
 * 渲染端适配器工厂（计划 v2 §3.6 / §3.7 / B5）。
 *
 * - fixture 模式必须同时满足 `NEXT_PUBLIC_HANDOUT_FIXTURE_MODE === "1"` 且 `NODE_ENV !== "production"`；
 *   `next build` / 打包产物（`NODE_ENV=production`）即使误设标志也一律返回真实适配器，**不返回夹具数据**；
 * - 真实适配器在 P0 切片 1 尚未接线（T3 / T10 落地真实 `window.desktopAPI` 与同源 `fetch` 实现），
 *   未接线前统一以 `IPC_UNAVAILABLE`（桌面）/ `NOT_IMPLEMENTED`（云端）降级，界面可重试、不白屏；
 * - 页面 / 组件只经本工厂拿适配器，切换 fixture ↔ 真实实现不需要改页面代码。
 */
export interface AdapterGateOptions {
  /** 覆盖构建标志（测试用，缺省读取 `process.env.NEXT_PUBLIC_HANDOUT_FIXTURE_MODE`）。 */
  fixtureFlag?: string | undefined;
  /** 覆盖运行环境（测试用，缺省读取 `process.env.NODE_ENV`）。 */
  nodeEnv?: string | undefined;
}

function isFixtureMode(options: AdapterGateOptions): boolean {
  const fixtureFlag = options.fixtureFlag ?? process.env.NEXT_PUBLIC_HANDOUT_FIXTURE_MODE;
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV;
  return isRendererFixtureMode(fixtureFlag, nodeEnv);
}

function desktopUnavailable(): never {
  return throwAppError("IPC_UNAVAILABLE", "本地桌面服务尚未接入，请稍后重试", {
    retryable: true,
    guidance: "确认 Electron 预加载桥可用后重试；fixture 示例模式需显式启用",
  });
}

function cloudUnavailable(): never {
  return throwAppError("NOT_IMPLEMENTED", "云端能力尚未接入（合成样例模式需显式启用）", {
    retryable: false,
  });
}

/** 真实模式（未接线）桌面适配器：全部通道返回 `IPC_UNAVAILABLE`，绝不返回夹具数据。 */
function createUnavailableDesktopAdapter(): DesktopAdapter {
  return {
    async getAppInfo() {
      return desktopUnavailable();
    },
    course: {
      async list() {
        return desktopUnavailable();
      },
      async create() {
        return desktopUnavailable();
      },
    },
    handout: {
      async pickFile() {
        return desktopUnavailable();
      },
      async import() {
        return desktopUnavailable();
      },
      async discardCandidate() {
        return desktopUnavailable();
      },
      async listVersions() {
        return desktopUnavailable();
      },
      async list() {
        return desktopUnavailable();
      },
      async getVersion() {
        return desktopUnavailable();
      },
    },
    parse: {
      async start() {
        return desktopUnavailable();
      },
      async cancel() {
        return desktopUnavailable();
      },
      onProgress() {
        return () => {};
      },
    },
    structure: {
      async getTree() {
        return desktopUnavailable();
      },
      async getParagraphs() {
        return desktopUnavailable();
      },
      async getMetadata() {
        return desktopUnavailable();
      },
      async changeLevel() {
        return desktopUnavailable();
      },
      async mergeNodes() {
        return desktopUnavailable();
      },
      async previewDelete() {
        return desktopUnavailable();
      },
      async deleteHeaderFooter() {
        return desktopUnavailable();
      },
      async listCorrections() {
        return desktopUnavailable();
      },
      async revert() {
        return desktopUnavailable();
      },
      async getHeaderFooterCandidates() {
        return desktopUnavailable();
      },
      async exportJson() {
        return desktopUnavailable();
      },
      async previewSource() {
        return desktopUnavailable();
      },
    },
    chunk: {
      async start() {
        return desktopUnavailable();
      },
      async cancel() {
        return desktopUnavailable();
      },
      onProgress() {
        return () => {};
      },
      async getResult() {
        return desktopUnavailable();
      },
      async getStatus() {
        return desktopUnavailable();
      },
      async listChunks() {
        return desktopUnavailable();
      },
      async getStats() {
        return desktopUnavailable();
      },
    },
    sync: {
      async getState() {
        return desktopUnavailable();
      },
      async setEnabled() {
        return desktopUnavailable();
      },
      async getVersionStatus() {
        return desktopUnavailable();
      },
    },
    source: {
      async locate() {
        return desktopUnavailable();
      },
    },
    export: {
      async printToPdf() {
        return desktopUnavailable();
      },
    },
  };
}

/** 真实模式（未接线）云端适配器：全部业务请求返回 `NOT_IMPLEMENTED`，绝不返回夹具数据。 */
function createUnavailableCloudAdapter(): CloudAdapter {
  return {
    auth: {
      async getSession() {
        return cloudUnavailable();
      },
      async login() {
        return cloudUnavailable();
      },
      async logout() {
        return cloudUnavailable();
      },
    },
    qa: {
      async ask() {
        return cloudUnavailable();
      },
      async listRecords() {
        return cloudUnavailable();
      },
    },
    evaluation: {
      async listBatches() {
        return cloudUnavailable();
      },
      async createBatch() {
        return cloudUnavailable();
      },
      async getOptions() {
        return cloudUnavailable();
      },
      subscribeBatchProgress(_listener, options) {
        options?.onFallback?.("unsupported");
        return () => {};
      },
    },
    report: {
      async getBundle() {
        return cloudUnavailable();
      },
      async getDimensions() {
        return cloudUnavailable();
      },
      async getErrorTypes() {
        return cloudUnavailable();
      },
      async getItems() {
        return cloudUnavailable();
      },
    },
    knowledgeBase: {
      async getStatus() {
        return cloudUnavailable();
      },
    },
  };
}

/** 创建渲染端桌面适配器：仅双条件硬门禁通过时返回 fixture 实现，否则返回真实（未接线）实现。 */
export function createDesktopAdapter(options: AdapterGateOptions = {}): DesktopAdapter {
  return isFixtureMode(options) ? createFixtureDesktopAdapter() : createUnavailableDesktopAdapter();
}

/** 创建渲染端云端（同源 BFF）适配器：仅双条件硬门禁通过时返回 fixture 实现，否则返回真实（未接线）实现。 */
export function createCloudAdapter(options: AdapterGateOptions = {}): CloudAdapter {
  return isFixtureMode(options) ? createFixtureCloudAdapter() : createUnavailableCloudAdapter();
}
