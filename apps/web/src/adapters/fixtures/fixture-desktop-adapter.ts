import type { CorrectionRecord, HandoutVersionSummary } from "@handout/contracts";
import {
  changeLevelInputSchema,
  courseCreateInputSchema,
  courseCreateResultSchema,
  courseListResultSchema,
  deleteHeaderFooterInputSchema,
  deletePreviewResultSchema,
  discardCandidateInputSchema,
  exportJsonInputSchema,
  exportJsonResultSchema,
  exportPrintToPdfInputSchema,
  getHeaderFooterCandidatesInputSchema,
  getMetadataInputSchema,
  getParagraphsInputSchema,
  getTreeInputSchema,
  handoutGetVersionInputSchema,
  handoutGetVersionResultSchema,
  handoutListInputSchema,
  handoutListResultSchema,
  importInputSchema,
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
  pickFileResultSchema,
  previewDeleteInputSchema,
  previewSourceInputSchema,
  revertInputSchema,
  sourceLocateInputSchema,
  syncGetVersionStatusInputSchema,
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

  type FixtureCourse = (typeof state.courses)[number];
  type FixtureHandout = (typeof state.handouts)[number];

  /** 解析导入归属课程：显式 courseId 必须存在；否则按 courseTitle ?? title 查找或创建默认课程。 */
  const resolveImportCourse = (parsed: ImportInput): FixtureCourse => {
    if (parsed.courseId !== undefined) {
      const course = state.courses.find((candidate) => candidate.courseId === parsed.courseId);
      if (course === undefined) {
        throwAppError("COURSE_NOT_FOUND", "未找到归属课程（合成样例数据）");
      }
      return course;
    }
    const name = parsed.courseTitle ?? parsed.title;
    const existing = state.courses.find((candidate) => candidate.name === name);
    if (existing !== undefined) {
      return existing;
    }
    const created: FixtureCourse = {
      courseId: `11111111-1111-4111-8111-${String(900 + state.courses.length).padStart(12, "0")}`,
      name,
      createdAt: FIXTURE_TIMESTAMPS.updatedAt,
    };
    state.courses.push(created);
    return created;
  };

  /** 解析导入归属讲义：显式 handoutId 必须存在且归属课程；否则按 handoutTitle ?? title 查找或创建。 */
  const resolveImportHandout = (parsed: ImportInput, courseId: string): FixtureHandout => {
    if (parsed.handoutId !== undefined) {
      const handout = state.handouts.find((candidate) => candidate.handoutId === parsed.handoutId);
      if (handout === undefined || handout.courseId !== courseId) {
        throwAppError("HANDOUT_NOT_FOUND", "未找到归属讲义（合成样例数据）");
      }
      return handout;
    }
    const title = parsed.handoutTitle ?? parsed.title;
    const existing = state.handouts.find(
      (candidate) => candidate.courseId === courseId && candidate.title === title,
    );
    if (existing !== undefined) {
      return existing;
    }
    const created: FixtureHandout = {
      handoutId: `22222222-2222-4222-8222-${String(900 + state.handouts.length).padStart(12, "0")}`,
      courseId,
      title,
    };
    state.handouts.push(created);
    return created;
  };

  /**
   * 解析导入归属（先校验既有实体，再创建默认课程 / 讲义，失败不留下孤立数据）：
   * - 显式 handoutId 必须已存在，且若同时提供 courseId 必须归属该课程；未提供 courseId 时沿用讲义所属课程；
   * - 否则显式 courseId 必须存在，缺省按 courseTitle ?? title 查找 / 创建课程；
   * - 未提供 handoutId 时按 handoutTitle ?? title 在目标课程下查找 / 创建讲义。
   */
  const resolveImportTarget = (
    parsed: ImportInput,
  ): { course: FixtureCourse; handout: FixtureHandout } => {
    let selectedCourse: FixtureCourse | undefined;
    if (parsed.courseId !== undefined) {
      selectedCourse = state.courses.find((candidate) => candidate.courseId === parsed.courseId);
      if (selectedCourse === undefined) {
        throwAppError("COURSE_NOT_FOUND", "未找到归属课程（合成样例数据）");
      }
    }
    if (parsed.handoutId !== undefined) {
      const handout = state.handouts.find((candidate) => candidate.handoutId === parsed.handoutId);
      if (
        handout === undefined ||
        (selectedCourse !== undefined && handout.courseId !== selectedCourse.courseId)
      ) {
        throwAppError("HANDOUT_NOT_FOUND", "未找到归属讲义（合成样例数据）");
      }
      const course =
        selectedCourse ??
        state.courses.find((candidate) => candidate.courseId === handout.courseId);
      if (course === undefined) {
        throwAppError("COURSE_NOT_FOUND", "未找到归属课程（合成样例数据）");
      }
      return { course, handout };
    }
    const course = selectedCourse ?? resolveImportCourse(parsed);
    const handout = resolveImportHandout(parsed, course.courseId);
    return { course, handout };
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
        const { name } = parseAdapterInput(
          courseCreateInputSchema,
          input,
          "课程名称不能为空",
          "name",
        );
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
        const parsed = parseAdapterInput(importInputSchema, input, "导入参数不合法", "candidateId");
        const { course, handout } = resolveImportTarget(parsed);
        state.importSequence += 1;
        const handoutVersionId = `33333333-3333-4333-8333-${String(990 + state.importSequence).padStart(12, "0")}`;
        const result = createFixtureImportResult({
          handoutVersionId,
          courseId: course.courseId,
          handoutId: handout.handoutId,
          title: parsed.title,
        });
        state.versions.push({
          schemaVersion: 1,
          handoutVersionId,
          courseId: course.courseId,
          handoutId: handout.handoutId,
          title: parsed.title,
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
        parseAdapterInput(discardCandidateInputSchema, input, "丢弃候选参数不合法", "candidateId");
        return unwrapIpcResult({ ok: true, data: { discarded: true } });
      },
      async listVersions(input) {
        record("handout.listVersions", input);
        const parsed = parseAdapterInput(
          listVersionsInputSchema,
          input === undefined ? {} : input,
          "版本列表参数不合法",
        );
        const filtered = state.versions.filter((version) => {
          if (parsed.courseId !== undefined && version.courseId !== parsed.courseId) {
            return false;
          }
          if (parsed.handoutId !== undefined && version.handoutId !== parsed.handoutId) {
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
        const parsed = parseAdapterInput(
          handoutListInputSchema,
          input,
          "讲义列表参数不合法",
          "courseId",
        );
        if (!state.courses.some((course) => course.courseId === parsed.courseId)) {
          throwAppError("COURSE_NOT_FOUND", "未找到课程（合成样例数据）");
        }
        const handouts = state.handouts.filter((handout) => handout.courseId === parsed.courseId);
        return unwrapIpcResult({
          ok: true,
          data: handoutListResultSchema.parse({ handouts }),
        });
      },
      async getVersion(input) {
        record("handout.getVersion", input);
        const parsed = parseAdapterInput(
          handoutGetVersionInputSchema,
          input,
          "讲义版本查询参数不合法",
          "handoutVersionId",
        );
        const version = resolveVersion(parsed.handoutVersionId);
        return unwrapIpcResult({
          ok: true,
          data: handoutGetVersionResultSchema.parse({ ...version }),
        });
      },
    },

    parse: {
      async start(input) {
        record("parse.start", input);
        const parsed = parseAdapterInput(
          parseStartInputSchema,
          input,
          "解析启动参数不合法",
          "handoutVersionId",
        );
        const version = resolveVersion(parsed.handoutVersionId);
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
        const parsed = parseAdapterInput(
          parseCancelInputSchema,
          input,
          "取消解析参数不合法",
          "handoutVersionId",
        );
        const version = resolveVersion(parsed.handoutVersionId);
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
        const parsed = parseAdapterInput(
          getTreeInputSchema,
          input,
          "结构查询参数不合法",
          "handoutVersionId",
        );
        const version = requireSucceeded(resolveVersion(parsed.handoutVersionId));
        const bundle = createFixtureStructureBundle(version, currentStructureVersion(version));
        return unwrapIpcResult({ ok: true, data: bundle.tree });
      },
      async getParagraphs(input) {
        record("structure.getParagraphs", input);
        const parsed = parseAdapterInput(
          getParagraphsInputSchema,
          input,
          "段落查询参数不合法",
          "handoutVersionId",
        );
        const version = requireSucceeded(resolveVersion(parsed.handoutVersionId));
        const bundle = createFixtureStructureBundle(version, currentStructureVersion(version));
        return unwrapIpcResult({ ok: true, data: bundle.sequence });
      },
      async getMetadata(input) {
        record("structure.getMetadata", input);
        const parsed = parseAdapterInput(
          getMetadataInputSchema,
          input,
          "元数据查询参数不合法",
          "handoutVersionId",
        );
        const version = resolveVersion(parsed.handoutVersionId);
        return unwrapIpcResult({ ok: true, data: createFixtureMetadata(version) });
      },
      async changeLevel(input: ChangeLevelInput) {
        record("structure.changeLevel", input);
        const parsed = parseAdapterInput(
          changeLevelInputSchema,
          input,
          "调整层级参数不合法",
          "nodeId",
        );
        const version = requireSucceeded(resolveVersion(parsed.handoutVersionId));
        const before = assertExpectedStructureVersion(version, parsed.expectedStructureVersion);
        return unwrapIpcResult({
          ok: true,
          data: applyCorrection(
            version,
            { correctionType: "change_level", params: parsed },
            before,
          ),
        });
      },
      async mergeNodes(input: MergeNodesInput) {
        record("structure.mergeNodes", input);
        const parsed = parseAdapterInput(
          mergeNodesInputSchema,
          input,
          "合并节点参数不合法",
          "nodeIds",
        );
        const version = requireSucceeded(resolveVersion(parsed.handoutVersionId));
        const before = assertExpectedStructureVersion(version, parsed.expectedStructureVersion);
        return unwrapIpcResult({
          ok: true,
          data: applyCorrection(version, { correctionType: "merge_nodes", params: parsed }, before),
        });
      },
      async previewDelete(input) {
        record("structure.previewDelete", input);
        const parsed = parseAdapterInput(
          previewDeleteInputSchema,
          input,
          "删除预览参数不合法",
          "nodeIds",
        );
        requireSucceeded(resolveVersion(parsed.handoutVersionId));
        const nodeIds = parsed.nodeIds ?? candidateParagraphIds;
        return unwrapIpcResult({
          ok: true,
          data: deletePreviewResultSchema.parse({
            schemaVersion: 1,
            handoutVersionId: parsed.handoutVersionId,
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
        const parsed = parseAdapterInput(
          deleteHeaderFooterInputSchema,
          input,
          "删除页眉页脚参数不合法",
          "nodeIds",
        );
        const version = requireSucceeded(resolveVersion(parsed.handoutVersionId));
        const before = assertExpectedStructureVersion(version, parsed.expectedStructureVersion);
        const nodeIds = parsed.nodeIds ?? candidateParagraphIds;
        if (nodeIds.length === 0) {
          throwAppError("CORRECTION_REJECTED", "没有可删除的重复页眉 / 页脚段落", {
            detail: { reasonCode: "NO_DELETE_CANDIDATES" },
          });
        }
        return unwrapIpcResult({
          ok: true,
          data: applyCorrection(
            version,
            { correctionType: "delete_header_footer", params: parsed, nodeIds },
            before,
          ),
        });
      },
      async listCorrections(input) {
        record("structure.listCorrections", input);
        const parsed = parseAdapterInput(
          listCorrectionsInputSchema,
          input,
          "校正记录查询参数不合法",
          "handoutVersionId",
        );
        requireSucceeded(resolveVersion(parsed.handoutVersionId));
        const records = state.corrections.get(parsed.handoutVersionId) ?? [];
        return unwrapIpcResult({
          ok: true,
          data: listCorrectionsResultSchema.parse({
            schemaVersion: 1,
            handoutVersionId: parsed.handoutVersionId,
            records,
          }),
        });
      },
      async revert(input: RevertInput) {
        record("structure.revert", input);
        const parsed = parseAdapterInput(
          revertInputSchema,
          input,
          "回退参数不合法",
          "targetStructureVersion",
        );
        const version = requireSucceeded(resolveVersion(parsed.handoutVersionId));
        const before = assertExpectedStructureVersion(version, parsed.expectedStructureVersion);
        if (parsed.targetStructureVersion >= before) {
          throwAppError("CORRECTION_REJECTED", "回退目标版本必须早于当前结构版本", {
            detail: { reasonCode: "REVERT_TARGET_INVALID" },
          });
        }
        return unwrapIpcResult({
          ok: true,
          data: applyCorrection(
            version,
            { correctionType: "revert_to_version", params: parsed },
            before,
          ),
        });
      },
      async getHeaderFooterCandidates(input) {
        record("structure.getHeaderFooterCandidates", input);
        const parsed = parseAdapterInput(
          getHeaderFooterCandidatesInputSchema,
          input,
          "页眉页脚候选查询参数不合法",
          "handoutVersionId",
        );
        requireSucceeded(resolveVersion(parsed.handoutVersionId));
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
        const parsed = parseAdapterInput(
          exportJsonInputSchema,
          input,
          "结构导出参数不合法",
          "handoutVersionId",
        );
        requireSucceeded(resolveVersion(parsed.handoutVersionId));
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
        const parsed = parseAdapterInput(
          previewSourceInputSchema,
          input,
          "原文预览参数不合法",
          "handoutVersionId",
        );
        const version = resolveVersion(parsed.handoutVersionId);
        if (version.pageIndexKind === null) {
          throwAppError("VERSION_NOT_PARSED", "讲义尚未解析成功，无法预览原文（合成样例数据）", {
            guidance: "请先完成解析",
          });
        }
        if (!version.localSourceAvailable) {
          throwAppError("SOURCE_FILE_NOT_FOUND", "本地原件缺失，无法打开原文（合成样例数据）", {
            guidance: "请重新导入原件或查看引用原文降级展示",
          });
        }
        return unwrapIpcResult({
          ok: true,
          data: createFixturePreviewSourceResult(version, parsed.nodeId),
        });
      },
    },

    // FOMA-31 `chunk:*` 域（PR #41 并入 DesktopApi）：切片 1 不消费切分结果，夹具模式不伪造切分产物，
    // 统一以 NOT_IMPLEMENTED 降级；后续切片按需补充契约形状夹具。
    chunk: {
      async start(input) {
        record("chunk.start", input);
        throwAppError("NOT_IMPLEMENTED", "夹具模式暂不提供切分任务（chunk:* 待联调接入）");
      },
      async cancel(input) {
        record("chunk.cancel", input);
        throwAppError("NOT_IMPLEMENTED", "夹具模式暂不提供切分任务（chunk:* 待联调接入）");
      },
      onProgress(_callback) {
        record("chunk.onProgress");
        return () => {};
      },
      async getResult(input) {
        record("chunk.getResult", input);
        throwAppError("NOT_IMPLEMENTED", "夹具模式暂不提供切分结果（chunk:* 待联调接入）");
      },
      async getStatus(input) {
        record("chunk.getStatus", input);
        throwAppError("NOT_IMPLEMENTED", "夹具模式暂不提供切分状态（chunk:* 待联调接入）");
      },
      async listChunks(input) {
        record("chunk.listChunks", input);
        throwAppError("NOT_IMPLEMENTED", "夹具模式暂不提供切分片段（chunk:* 待联调接入）");
      },
      async getStats(input) {
        record("chunk.getStats", input);
        throwAppError("NOT_IMPLEMENTED", "夹具模式暂不提供切分统计（chunk:* 待联调接入）");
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
        const parsed = parseAdapterInput(
          syncGetVersionStatusInputSchema,
          input,
          "版本同步状态查询参数不合法",
          "handoutVersionId",
        );
        resolveVersion(parsed.handoutVersionId);
        const status = FIXTURE_VERSION_SYNC_INDEX[parsed.handoutVersionId] ?? {
          syncState: "not_synced" as const,
          indexStatus: "absent" as const,
        };
        return unwrapIpcResult({
          ok: true,
          data: createFixtureVersionSyncStatus(
            parsed.handoutVersionId,
            status.syncState,
            status.indexStatus,
          ),
        });
      },
    },

    source: {
      async locate(input: SourceLocateInput) {
        record("source.locate", input);
        const parsed = parseAdapterInput(sourceLocateInputSchema, input, "定位入参不合法", "page");
        const version = resolveVersion(parsed.handoutVersionId);
        if (version.pageIndexKind === null) {
          throwAppError("VERSION_NOT_PARSED", "讲义尚未解析成功，无法定位原文（合成样例数据）", {
            guidance: "请先完成解析",
          });
        }
        return unwrapIpcResult({
          ok: true,
          data: createFixtureSourceLocateResult(parsed, version),
        });
      },
    },

    export: {
      async printToPdf(input: ExportPrintToPdfInput) {
        record("export.printToPdf", input);
        const parsed = parseAdapterInput(
          exportPrintToPdfInputSchema,
          input,
          "PDF 导出参数不合法",
          "batchId",
        );
        return unwrapIpcResult({
          ok: true,
          data: createFixtureExportPrintToPdfResult(parsed),
        });
      },
    },
  };

  return adapter;
}
