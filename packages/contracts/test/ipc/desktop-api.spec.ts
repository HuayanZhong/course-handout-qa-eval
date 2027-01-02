import { describe, expect, it } from "vitest";

import { appErrorSchema, type IpcResult } from "../../src/errors/app";
import {
  ALL_CONTROLLED_IPC_CHANNEL_NAMES,
  CHUNK_IPC_CHANNELS,
  EXPORT_IPC_CHANNELS,
  HANDOUT_IPC_CHANNELS,
  SOURCE_IPC_CHANNELS,
  SYNC_IPC_CHANNELS,
  WORKSPACE_IPC_CHANNELS,
  type DesktopApi,
} from "../../src/ipc/index";

const notImplemented = async <T>(): Promise<IpcResult<T>> => ({
  ok: false,
  error: { code: "NOT_IMPLEMENTED", message: "该通道尚未接入", retryable: false },
});

/** 以 `DesktopApi` 注解在编译期校验聚合类型覆盖 FOMA-30 + FOMA-33 全部方法。 */
const mockDesktopApi: DesktopApi = {
  getAppInfo: async () => ({ name: "course-handout-qa-eval", version: "0.0.0" }),
  handout: {
    pickFile: () => notImplemented(),
    import: () => notImplemented(),
    discardCandidate: () => notImplemented(),
    listVersions: () => notImplemented(),
    list: () => notImplemented(),
    getVersion: () => notImplemented(),
  },
  parse: {
    start: () => notImplemented(),
    cancel: () => notImplemented(),
    onProgress: () => () => {},
  },
  structure: {
    getTree: () => notImplemented(),
    getParagraphs: () => notImplemented(),
    getMetadata: () => notImplemented(),
    changeLevel: () => notImplemented(),
    mergeNodes: () => notImplemented(),
    previewDelete: () => notImplemented(),
    deleteHeaderFooter: () => notImplemented(),
    listCorrections: () => notImplemented(),
    revert: () => notImplemented(),
    getHeaderFooterCandidates: () => notImplemented(),
    exportJson: () => notImplemented(),
    previewSource: () => notImplemented(),
  },
  chunk: {
    start: () => notImplemented(),
    cancel: () => notImplemented(),
    onProgress: () => () => {},
    getResult: () => notImplemented(),
    getStatus: () => notImplemented(),
    listChunks: () => notImplemented(),
    getStats: () => notImplemented(),
  },
  course: {
    list: () => notImplemented(),
    create: () => notImplemented(),
  },
  sync: {
    getState: () => notImplemented(),
    setEnabled: () => notImplemented(),
    getVersionStatus: () => notImplemented(),
  },
  source: {
    locate: () => notImplemented(),
  },
  export: {
    printToPdf: () => notImplemented(),
  },
};

describe("DesktopApi aggregate", () => {
  it("satisfies the aggregate contract at runtime and keeps channel names unique", async () => {
    const data = await mockDesktopApi.handout.getVersion({ handoutVersionId: "hv-1" });
    expect(data.ok).toBe(false);
    const error = data.ok ? null : data.error;
    expect(appErrorSchema.parse(error).code).toBe("NOT_IMPLEMENTED");

    expect(new Set(ALL_CONTROLLED_IPC_CHANNEL_NAMES).size).toBe(
      ALL_CONTROLLED_IPC_CHANNEL_NAMES.length,
    );
    expect(ALL_CONTROLLED_IPC_CHANNEL_NAMES).toContain("course:create");
    expect(ALL_CONTROLLED_IPC_CHANNEL_NAMES).toContain("handout:getVersion");
    expect(ALL_CONTROLLED_IPC_CHANNEL_NAMES).toContain("handout:list");
    expect(ALL_CONTROLLED_IPC_CHANNEL_NAMES).toContain("source:locate");
    expect(ALL_CONTROLLED_IPC_CHANNEL_NAMES).toContain("export:printToPdf");
    expect(ALL_CONTROLLED_IPC_CHANNEL_NAMES).toContain("app:info");
    expect(ALL_CONTROLLED_IPC_CHANNEL_NAMES).toContain("chunk:start");
    expect(ALL_CONTROLLED_IPC_CHANNEL_NAMES).toContain("chunk:progress");
    expect(ALL_CONTROLLED_IPC_CHANNEL_NAMES).not.toContain("handout:create");
    expect(Object.values(CHUNK_IPC_CHANNELS)).toContain("chunk:getStats");
    expect(Object.values(HANDOUT_IPC_CHANNELS)).toContain("structure:getTree");
    expect(Object.values(WORKSPACE_IPC_CHANNELS)).toContain("course:list");
    expect(Object.values(SYNC_IPC_CHANNELS)).toContain("sync:setEnabled");
    expect(SOURCE_IPC_CHANNELS.locate).toBe("source:locate");
    expect(EXPORT_IPC_CHANNELS.printToPdf).toBe("export:printToPdf");
  });
});
