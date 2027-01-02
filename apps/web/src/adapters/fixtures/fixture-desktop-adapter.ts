import type { CorrectionRecord, HandoutVersionSummary } from "@handout/contracts";
import {
  courseCreateInputSchema,
  courseCreateResultSchema,
  courseListResultSchema,
  deletePreviewResultSchema,
  exportJsonResultSchema,
  exportPrintToPdfInputSchema,
  handoutGetVersionResultSchema,
  handoutListResultSchema,
  importInputSchema,
  listCorrectionsResultSchema,
  listHeaderFooterCandidatesResultSchema,
  listVersionsResultSchema,
  parseCancelResultSchema,
  parseStartResultSchema,
  pickFileResultSchema,
  syncSetEnabledInputSchema,
  type ChangeLevelInput,
  type DeleteHeaderFooterInput,
  type ExportPrintToPdfInput,
  type ImportInput,
  type MergeNodesInput,
  type RevertInput,
  type SourceLocateInput,
} from "@handout/contracts/ipc";

import { parseAdapterInput, throwAppError } from "../app-error";
import { unwrapIpcResult } from "../ipc-result";
import type { DesktopAdapter } from "../types";
import { createAdapterCallRecorder, type AdapterCallRecorder } from "./adapter-call";
import {
  FIXTURE_IDS,
  FIXTURE_TIMESTAMPS,
  FIXTURE_VERSION_SYNC_INDEX,
  createFixtureAppInfo,
  createFixtureCorrectionResult,
  createFixtureCourses,
  createFixtureExportPrintToPdfResult,
  createFixtureHandouts,
  createFixtureImportResult,
  createFixtureMetadata,
  createFixturePickFileResult,
  createFixturePreviewSourceResult,
  createFixtureSourceLocateResult,
  createFixtureStructureBundle,
  createFixtureVersionSyncStatus,
  createFixtureVersions,
} from "./fixture-data";

export interface FixtureDesktopAdapterOptions {
  recorder?: AdapterCallRecorder;
}

interface FixtureDesktopState {
  courses: ReturnType<typeof createFixtureCourses>;
  handouts: ReturnType<typeof createFixtureHandouts>;
  versions: HandoutVersionSummary[];
  sync: {
    switch: "on" | "off" | "unknown";
    availability: "available" | "not_connected" | "read_failed";
  };
  corrections: Map<string, CorrectionRecord[]>;
  importSequence: number;
}

/**
 * 渲染端 fixture 模式的 `DesktopAdapter`（mock `window.desktopAPI` 的等价实现）。
 *
 * - 所有返回数据经 `@handout/contracts` / `@handout/contracts/ipc` schema 校验；
 * - 纯内存状态：不写本地工作区 / 磁盘 / 浏览器存储，不发任何网络请求；
 * - 预期降级（`source:locate` 的 `source_missing` / `located_degraded` / `locate_failed`）以正常返回值表达，
 *   不抛错误；只有真实失败才抛 `AppError`。
 */
function currentStructureVersion(version: HandoutVersionSummary): number {
  return version.structureVersion ?? 1;
}

function requireSucceeded(version: HandoutVersionSummary): HandoutVersionSummary {
  if (version.versionStatus === "parsing") {
    throwAppError("PARSE_IN_PROGRESS", "解析进行中，暂不可读取结构（合成样例数据）", {
      retryable: true,
    });
  }
  if (version.versionStatus !== "succeeded") {
    throwAppError("VERSION_NOT_PARSED", "讲义尚未解析成功（合成样例数据）", {
      guidance: "请先完成解析",
    });
  }
  return version;
}

function assertExpectedStructureVersion(
  version: HandoutVersionSummary,
  expectedStructureVersion: number,
): number {
  const current = currentStructureVersion(version);
  if (expectedStructureVersion !== current) {
    throwAppError("STALE_STRUCTURE_VERSION", "结构版本已变化，请刷新后重试（合成样例数据）", {
      retryable: true,
      guidance: "重新加载结构树后再操作",
    });
  }
  return current;
}

export function createFixtureDesktopAdapter(
  options: FixtureDesktopAdapterOptions = {},
): DesktopAdapter {
  const recorder = options.recorder ?? createAdapterCallRecorder();
  const versions = createFixtureVersions();
  const state: FixtureDesktopState = {
    courses: createFixtureCourses(),
    handouts: createFixtureHandouts(),
    versions,
    sync: { switch: "off", availability: "available" },
    corrections: new Map(),
    importSequence: 0,
  };

  const record = (method: string, input?: unknown): void => {
    recorder.record("desktop", method, input);
  };

  const findVersion = (handoutVersionId: string): HandoutVersionSummary | undefined =>
    state.versions.find((version) => version.handoutVersionId === handoutVersionId);

  const resolveVersion = (handoutVersionId: string): HandoutVersionSummary => {
    const version = findVersion(handoutVersionId);
    if (version === undefined) {
      throwAppError("HANDOUT_VERSION_NOT_FOUND", "未找到讲义版本（合成样例数据）");
    }
    return version;
  };

  const applyCorrection = (
    version: HandoutVersionSummary,
    spec: Parameters<typeof createFixtureCorrectionResult>[1],
    beforeStructureVersion: number,
  ) => {
    const result = createFixtureCorrectionResult(version, spec, beforeStructureVersion);
    const versionIndex = state.versions.findIndex(
      (candidate) => candidate.handoutVersionId === version.handoutVersionId,
    );
    if (versionIndex >= 0) {
      state.versions[versionIndex] = { ...version, structureVersion: result.structureVersion };
    }
    const records = state.corrections.get(version.handoutVersionId) ?? [];
    records.push(result.correction);
    state.corrections.set(version.handoutVersionId, records);
    return result;
  };

  const candidateParagraphIds = ["node-paragraph-0003"];

  const adapter: DesktopAdapter = {
    async getAppInfo() {
      record("getAppInfo");
      return createFixtureAppInfo();
    },

    course: {
      async list() {
        record("course.list");
        return unwrapIpcResult({
          ok: true,
          data: courseListResultSchema.parse({ courses: [...state.courses] }),
        });
      },
      async create(input) {
        record("course.create", input);
        const parsed = courseCreateInputSchema.safeParse(input);
        const name = parsed.success ? parsed.data.name.trim() : "";
        if (name.length === 0) {
          throwAppError("VALIDATION_ERROR", "课程名称不能为空", {
            detail: { field: "name" },
          });
        }
        if (state.courses.some((course) => course.name === name)) {
          throwAppError("CONFLICT", "课程名称已存在");
        }
        const course = {
          courseId: `11111111-1111-4111-8111-${String(900 + state.courses.length).padStart(12, "0")}`,
          name,
          createdAt: FIXTURE_TIMESTAMPS.updatedAt,
        };
        state.courses.push(course);
        return unwrapIpcResult({
          ok: true,
          data: courseCreateResultSchema.parse({ course }),
        });
      },
    },

    handout: {
      async pickFile() {
        record("handout.pickFile");
        return unwrapIpcResult({
          ok: true,
          data: pickFileResultSchema.parse(createFixturePickFileResult()),
        });
      },
      async import(input: ImportInput) {
        record("handout.import", input);
        parseAdapterInput(importInputSchema, input, "导入参数不合法", "candidateId");
        let courseId = input.courseId;
        if (courseId !== undefined) {
          const course = state.courses.find((candidate) => candidate.courseId === courseId);
          if (course === undefined) {
            throwAppError("COURSE_NOT_FOUND", "未找到归属课程（合成样例数据）");
          }
        }
        let handoutId = input.handoutId;
        if (handoutId !== undefined) {
          const handout = state.handouts.find((candidate) => candidate.handoutId === handoutId);
          if (handout === undefined || (courseId !== undefined && handout.courseId !== courseId)) {
            throwAppError("HANDOUT_NOT_FOUND", "未找到归属讲义（合成样例数据）");
          }
          courseId = handout.courseId;
        } else {
          courseId = courseId ?? FIXTURE_IDS.courseDs;
          const handout = state.handouts.find((candidate) => candidate.courseId === courseId);
          handoutId = handout?.handoutId ?? FIXTURE_IDS.handoutDs;
        }
        state.importSequence += 1;
        const handoutVersionId = `33333333-3333-4333-8333-${String(990 + state.importSequence).padStart(12, "0")}`;
        const result = createFixtureImportResult({
          handoutVersionId,
          courseId,
          handoutId,
          title: input.title,
        });
        state.versions.push({
          schemaVersion: 1,
          handoutVersionId,
          courseId,
          handoutId,
          title: input.title,
          format: "pdf",
          versionStatus: "pending",
          structureVersion: null,
          totalPages: null,
          pageIndexKind: null,
          localSourceAvailable: true,
          createdAt: FIXTURE_TIMESTAMPS.updatedAt,
          updatedAt: FIXTURE_TIMESTAMPS.updatedAt,
        });
        return unwrapIpcResult({ ok: true, data: result });
      },
      async discardCandidate(input) {
        record("handout.discardCandidate", input);
        return unwrapIpcResult({ ok: true, data: { discarded: true } });
      },
      async listVersions(input) {
        record("handout.listVersions", input);
        const filtered = state.versions.filter((version) => {
          if (input?.courseId !== undefined && version.courseId !== input.courseId) {
            return false;
          }
          if (input?.handoutId !== undefined && version.handoutId !== input.handoutId) {
            return false;
          }
          return true;
        });
        return unwrapIpcResult({
          ok: true,
          data: listVersionsResultSchema.parse({
            schemaVersion: 1,
            versions: filtered.map((version) => ({ ...version })),
          }),
        });
      },
      async list(input) {
        record("handout.list", input);
        if (!state.courses.some((course) => course.courseId === input.courseId)) {
          throwAppError("COURSE_NOT_FOUND", "未找到课程（合成样例数据）");
        }
        const handouts = state.handouts.filter((handout) => handout.courseId === input.courseId);
        return unwrapIpcResult({
          ok: true,
          data: handoutListResultSchema.parse({ handouts }),
        });
      },
      async getVersion(input) {
        record("handout.getVersion", input);
        const version = resolveVersion(input.handoutVersionId);
        return unwrapIpcResult({
          ok: true,
          data: handoutGetVersionResultSchema.parse({ ...version }),
        });
      },
    },

    parse: {
      async start(input) {
        record("parse.start", input);
        const version = resolveVersion(input.handoutVersionId);
        if (version.versionStatus === "parsing") {
          throwAppError("PARSE_IN_PROGRESS", "解析正在进行中", { retryable: true });
        }
        if (version.versionStatus === "succeeded") {
          throwAppError(
            "VERSION_ALREADY_PARSED",
            "已解析成功的版本不允许原地重解析，请新建讲义版本",
            { guidance: "重新导入讲义以创建新版本" },
          );
        }
        const versionIndex = state.versions.findIndex(
          (candidate) => candidate.handoutVersionId === version.handoutVersionId,
        );
        if (versionIndex >= 0) {
          state.versions[versionIndex] = { ...version, versionStatus: "parsing" };
        }
        return unwrapIpcResult({
          ok: true,
          data: parseStartResultSchema.parse({
            schemaVersion: 1,
            handoutVersionId: version.handoutVersionId,
            parseJobId: `job-${version.handoutVersionId}-mock`,
            status: "running",
          }),
        });
      },
      async cancel(input) {
        record("parse.cancel", input);
        const version = resolveVersion(input.handoutVersionId);
        if (version.versionStatus === "parsing") {
          const versionIndex = state.versions.findIndex(
            (candidate) => candidate.handoutVersionId === version.handoutVersionId,
          );
          if (versionIndex >= 0) {
            state.versions[versionIndex] = { ...version, versionStatus: "cancelled" };
          }
          return unwrapIpcResult({
            ok: true,
            data: parseCancelResultSchema.parse({ status: "cancelled" }),
          });
        }
        return unwrapIpcResult({
          ok: true,
          data: parseCancelResultSchema.parse({ status: "not_running" }),
        });
      },
      onProgress(callback) {
        record("parse.onProgress");
        const listeners = new Set([callback]);
        return () => {
          listeners.clear();
        };
      },
    },

    structure: {
      async getTree(input) {
        record("structure.getTree", input);
        const version = requireSucceeded(resolveVersion(input.handoutVersionId));
        const bundle = createFixtureStructureBundle(version, currentStructureVersion(version));
        return unwrapIpcResult({ ok: true, data: bundle.tree });
      },
      async getParagraphs(input) {
        record("structure.getParagraphs", input);
        const version = requireSucceeded(resolveVersion(input.handoutVersionId));
        const bundle = createFixtureStructureBundle(version, currentStructureVersion(version));
        return unwrapIpcResult({ ok: true, data: bundle.sequence });
      },
      async getMetadata(input) {
        record("structure.getMetadata", input);
        const version = resolveVersion(input.handoutVersionId);
        return unwrapIpcResult({ ok: true, data: createFixtureMetadata(version) });
      },
      async changeLevel(input: ChangeLevelInput) {
        record("structure.changeLevel", input);
        const version = requireSucceeded(resolveVersion(input.handoutVersionId));
        const before = assertExpectedStructureVersion(version, input.expectedStructureVersion);
        return unwrapIpcResult({
          ok: true,
          data: applyCorrection(version, { correctionType: "change_level", params: input }, before),
        });
      },
      async mergeNodes(input: MergeNodesInput) {
        record("structure.mergeNodes", input);
        const version = requireSucceeded(resolveVersion(input.handoutVersionId));
        const before = assertExpectedStructureVersion(version, input.expectedStructureVersion);
        if (input.nodeIds.length < 2) {
          throwAppError("VALIDATION_ERROR", "合并至少需要 2 个同级相邻节点", {
            detail: { field: "nodeIds" },
          });
        }
        return unwrapIpcResult({
          ok: true,
          data: applyCorrection(version, { correctionType: "merge_nodes", params: input }, before),
        });
      },
      async previewDelete(input) {
        record("structure.previewDelete", input);
        requireSucceeded(resolveVersion(input.handoutVersionId));
        if (
          input.mode === "selected" &&
          (input.nodeIds === undefined || input.nodeIds.length === 0)
        ) {
          throwAppError("VALIDATION_ERROR", "请选择要删除的页眉 / 页脚段落", {
            detail: { field: "nodeIds" },
          });
        }
        const nodeIds = input.nodeIds ?? candidateParagraphIds;
        return unwrapIpcResult({
          ok: true,
          data: deletePreviewResultSchema.parse({
            schemaVersion: 1,
            handoutVersionId: input.handoutVersionId,
            ruleVersion: "v1",
            hits: nodeIds.map((paragraphId) => ({
              paragraphId,
              page: 2,
              textPreview: "合成样例页脚文本（重复出现）",
              isHeaderFooterCandidate: true,
              groupKey: "group-footer-0001",
            })),
            estimatedAffectedCount: nodeIds.length,
          }),
        });
      },
      async deleteHeaderFooter(input: DeleteHeaderFooterInput) {
        record("structure.deleteHeaderFooter", input);
        const version = requireSucceeded(resolveVersion(input.handoutVersionId));
        const before = assertExpectedStructureVersion(version, input.expectedStructureVersion);
        if (
          input.mode === "selected" &&
          (input.nodeIds === undefined || input.nodeIds.length === 0)
        ) {
          throwAppError("VALIDATION_ERROR", "请选择要删除的页眉 / 页脚段落", {
            detail: { field: "nodeIds" },
          });
        }
        const nodeIds = input.nodeIds ?? candidateParagraphIds;
        if (nodeIds.length === 0) {
          throwAppError("CORRECTION_REJECTED", "没有可删除的重复页眉 / 页脚段落", {
            detail: { reasonCode: "NO_DELETE_CANDIDATES" },
          });
        }
        return unwrapIpcResult({
          ok: true,
          data: applyCorrection(
            version,
            { correctionType: "delete_header_footer", params: input, nodeIds },
            before,
          ),
        });
      },
      async listCorrections(input) {
        record("structure.listCorrections", input);
        requireSucceeded(resolveVersion(input.handoutVersionId));
        const records = state.corrections.get(input.handoutVersionId) ?? [];
        return unwrapIpcResult({
          ok: true,
          data: listCorrectionsResultSchema.parse({
            schemaVersion: 1,
            handoutVersionId: input.handoutVersionId,
            records,
          }),
        });
      },
      async revert(input: RevertInput) {
        record("structure.revert", input);
        const version = requireSucceeded(resolveVersion(input.handoutVersionId));
        const before = assertExpectedStructureVersion(version, input.expectedStructureVersion);
        if (input.targetStructureVersion >= before) {
          throwAppError("CORRECTION_REJECTED", "回退目标版本必须早于当前结构版本", {
            detail: { reasonCode: "REVERT_TARGET_INVALID" },
          });
        }
        return unwrapIpcResult({
          ok: true,
          data: applyCorrection(
            version,
            { correctionType: "revert_to_version", params: input },
            before,
          ),
        });
      },
      async getHeaderFooterCandidates(input) {
        record("structure.getHeaderFooterCandidates", input);
        requireSucceeded(resolveVersion(input.handoutVersionId));
        return unwrapIpcResult({
          ok: true,
          data: listHeaderFooterCandidatesResultSchema.parse({
            schemaVersion: 1,
            ruleVersion: "v1",
            groups: [
              {
                groupKey: "group-footer-0001",
                normalizedTextPreview: "第 1 页 · 合成样例页脚",
                paragraphIds: [...candidateParagraphIds],
                pages: [1, 2],
                reason: "repeated_across_pages",
                ruleVersion: "v1",
              },
            ],
          }),
        });
      },
      async exportJson(input) {
        record("structure.exportJson", input);
        requireSucceeded(resolveVersion(input.handoutVersionId));
        return unwrapIpcResult({
          ok: true,
          data: exportJsonResultSchema.parse({
            status: "exported",
            fileName: "handout-structure-export.json",
          }),
        });
      },
      async previewSource(input) {
        record("structure.previewSource", input);
        const version = resolveVersion(input.handoutVersionId);
        if (!version.localSourceAvailable) {
          throwAppError("SOURCE_FILE_NOT_FOUND", "本地原件缺失，无法打开原文（合成样例数据）", {
            guidance: "请重新导入原件或查看引用原文降级展示",
          });
        }
        return unwrapIpcResult({
          ok: true,
          data: createFixturePreviewSourceResult(version, input.nodeId),
        });
      },
    },

    sync: {
      async getState() {
        record("sync.getState");
        return unwrapIpcResult({ ok: true, data: { ...state.sync } });
      },
      async setEnabled(input) {
        record("sync.setEnabled", input);
        const parsed = parseAdapterInput(
          syncSetEnabledInputSchema,
          input,
          "同步开关入参不合法",
          "enabled",
        );
        if (state.sync.availability !== "available") {
          throwAppError("NOT_IMPLEMENTED", "同步协调器尚未接入", {
            guidance: "等待同步能力就绪后可开启",
          });
        }
        state.sync = { ...state.sync, switch: parsed.enabled ? "on" : "off" };
        return unwrapIpcResult({ ok: true, data: { ...state.sync } });
      },
      async getVersionStatus(input) {
        record("sync.getVersionStatus", input);
        resolveVersion(input.handoutVersionId);
        const status = FIXTURE_VERSION_SYNC_INDEX[input.handoutVersionId] ?? {
          syncState: "unknown" as const,
          indexStatus: "unknown" as const,
        };
        return unwrapIpcResult({
          ok: true,
          data: createFixtureVersionSyncStatus(
            input.handoutVersionId,
            status.syncState,
            status.indexStatus,
          ),
        });
      },
    },

    source: {
      async locate(input: SourceLocateInput) {
        record("source.locate", input);
        const version = resolveVersion(input.handoutVersionId);
        return unwrapIpcResult({
          ok: true,
          data: createFixtureSourceLocateResult(input, version),
        });
      },
    },

    export: {
      async printToPdf(input: ExportPrintToPdfInput) {
        record("export.printToPdf", input);
        parseAdapterInput(exportPrintToPdfInputSchema, input, "PDF 导出参数不合法", "batchId");
        return unwrapIpcResult({
          ok: true,
          data: createFixtureExportPrintToPdfResult(input),
        });
      },
    },
  };

  return adapter;
}
