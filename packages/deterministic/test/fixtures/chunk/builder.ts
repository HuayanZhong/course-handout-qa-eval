import {
  NODE_LEVEL_BY_TYPE,
  type NormalizedParagraph,
  type NormalizedParagraphSequence,
  type PageSegment,
  type StructureNode,
  type StructureTree,
} from "@handout/contracts";

import { sha256Hex } from "../../../src/citation/sha256.ts";
import { canonicalJson } from "../../../src/structure/canonicalize.ts";
import { codePointLength } from "../../../src/text/code-point.ts";

/**
 * 模块 2 合成夹具构造器（仅测试用，合成 / 脱敏小样本）。
 *
 * 按声明式节点树生成满足 `@handout/contracts`（FOMA-30 v3 + 空序列勘误）的结构树与
 * 规范化正文段落序列（码点坐标、仅正文 `normalizedBodyText`、段落 `pageSegments`、
 * 根级段落 `pathNodeIds = [nodeId]`、`nodes` DFS 前序），并计算 `structureContentHash`。
 */

export type HeadingType = "chapter" | "section" | "subsection";

export interface PageRunSpec {
  page: number;
  /** 段内相对码点起点（缺省接续上一段起点 / 0）。 */
  start?: number;
  /** 段内相对码点终点（缺省接续下一段起点 / 段长）。 */
  end?: number;
}

export type FixtureNodeSpec =
  | {
      kind: "heading";
      id: string;
      type: HeadingType;
      title: string;
      page?: number;
      children: FixtureNodeSpec[];
    }
  | {
      kind: "paragraph";
      id: string;
      text: string;
      page?: number;
      /** 缺省单页（`page ?? 1`）；`null` 表示无页码信息（`PAGE_INFO_UNAVAILABLE` 夹具）。 */
      pageRuns?: PageRunSpec[] | null;
    };

export interface FixtureOptions {
  handoutVersionId?: string;
  structureVersion?: number;
  totalPages?: number;
  pageIndexKind?: "pdf_physical" | "pptx_slide" | "docx_logical_page";
  /** 覆盖 rootId（用于 `ROOT_MISMATCH` 负例）。 */
  rootId?: string;
}

export interface BuiltFixture {
  handoutVersionId: string;
  structureTree: StructureTree;
  paragraphSequence: NormalizedParagraphSequence;
  structureContentHash: string;
  input: {
    handoutVersionId: string;
    structureTree: StructureTree;
    paragraphSequence: NormalizedParagraphSequence;
    structureContentHash: string;
  };
}

function normalizePageRuns(spec: NodeSpecParagraph, length: number): PageRunSpec[] | null {
  if (spec.pageRuns === null) {
    return null;
  }
  if (spec.pageRuns === undefined) {
    return [{ page: spec.page ?? 1, start: 0, end: length }];
  }
  const runs = spec.pageRuns;
  const resolved: Array<{ page: number; start: number; end: number }> = [];
  for (let index = 0; index < runs.length; index += 1) {
    const run = runs[index];
    if (run === undefined) {
      continue;
    }
    const previous = resolved[resolved.length - 1];
    const next = runs[index + 1];
    const start = run.start ?? (previous === undefined ? 0 : previous.end);
    const end = run.end ?? (next === undefined ? length : (next.start ?? length));
    resolved.push({ page: run.page, start, end });
  }
  return resolved;
}

type NodeSpecParagraph = Extract<FixtureNodeSpec, { kind: "paragraph" }>;

interface CollectedParagraph {
  order: number;
  charStart: number;
  charEnd: number;
  pageSegments: PageSegment[] | null;
  pageStart: number | null;
  pageEnd: number | null;
  pathNodeIds: string[];
}

export function buildChunkFixture(
  specs: FixtureNodeSpec[],
  options: FixtureOptions = {},
): BuiltFixture {
  const handoutVersionId = options.handoutVersionId ?? "hv-chunk-fixture-1";
  const structureVersion = options.structureVersion ?? 1;
  const pageIndexKind = options.pageIndexKind ?? "pdf_physical";
  const rootId = options.rootId ?? handoutVersionId;

  const nodes: StructureNode[] = [];
  const paragraphs: NormalizedParagraph[] = [];
  let nextCharStart = 0;
  let order = 0;

  const collectParagraph = (spec: NodeSpecParagraph, pathNodeIds: string[]): CollectedParagraph => {
    const textLength = codePointLength(spec.text);
    const charStart = nextCharStart;
    const charEnd = charStart + textLength;
    const runs = normalizePageRuns(spec, textLength);
    const pageSegments =
      runs === null
        ? null
        : runs.map((run) => ({
            page: run.page,
            charStart: charStart + (run.start ?? 0),
            charEnd: charStart + (run.end ?? textLength),
          }));
    const pageStart = pageSegments === null ? null : (pageSegments[0]?.page ?? null);
    const pageEnd =
      pageSegments === null ? null : (pageSegments[pageSegments.length - 1]?.page ?? null);
    const collected: CollectedParagraph = {
      order,
      charStart,
      charEnd,
      pageSegments,
      pageStart,
      pageEnd,
      pathNodeIds: [...pathNodeIds, spec.id],
    };
    order += 1;
    nextCharStart = charEnd + 1; // 单个 "\n" 分隔下一段落
    paragraphs.push({
      paragraphId: spec.id,
      nodeId: spec.id,
      order: collected.order,
      text: spec.text,
      pageStart,
      pageEnd,
      pageSegments,
      charStart,
      charEnd,
      pathNodeIds: collected.pathNodeIds,
    });
    return collected;
  };

  const buildNodes = (
    items: FixtureNodeSpec[],
    parentId: string,
    parentPath: string[],
  ): string[] => {
    const childIds: string[] = [];
    for (const item of items) {
      childIds.push(item.id);
      if (item.kind === "paragraph") {
        const collected = collectParagraph(item, parentPath);
        const anchorPage = item.page ?? collected.pageStart ?? 1;
        nodes.push({
          nodeId: item.id,
          nodeType: "paragraph",
          level: 4,
          title: null,
          text: item.text,
          parentId,
          childIds: [],
          pageStart: collected.pageStart ?? anchorPage,
          pageEnd: collected.pageEnd ?? anchorPage,
          charStart: collected.charStart,
          charEnd: collected.charEnd,
        });
      } else {
        // 先占位，待子节点收集完成后回填跨度。
        const node: StructureNode = {
          nodeId: item.id,
          nodeType: item.type,
          level: NODE_LEVEL_BY_TYPE[item.type],
          title: item.title,
          text: null,
          parentId,
          childIds: [],
          pageStart: item.page ?? 1,
          pageEnd: item.page ?? 1,
          charStart: null,
          charEnd: null,
        };
        nodes.push(node);
        const descendantBefore = paragraphs.length;
        const nestedChildIds = buildNodes(item.children, item.id, [...parentPath, item.id]);
        node.childIds = nestedChildIds;
        const descendantParagraphs = paragraphs.slice(descendantBefore);
        const first = descendantParagraphs[0];
        const last = descendantParagraphs[descendantParagraphs.length - 1];
        if (first !== undefined && last !== undefined) {
          node.charStart = first.charStart;
          node.charEnd = last.charEnd;
          const anchor = item.page ?? first.pageStart ?? 1;
          const lastPage = last.pageEnd ?? anchor;
          node.pageStart = anchor;
          node.pageEnd = Math.max(anchor, lastPage);
        } else {
          node.pageStart = item.page ?? 1;
          node.pageEnd = item.page ?? 1;
        }
      }
    }
    return childIds;
  };

  buildNodes(specs, rootId, []);

  const normalizedBodyText = paragraphs.map((paragraph) => paragraph.text).join("\n");
  let maxPage = 1;
  for (const paragraph of paragraphs) {
    if (paragraph.pageEnd !== null && paragraph.pageEnd > maxPage) {
      maxPage = paragraph.pageEnd;
    }
    if (paragraph.pageStart !== null && paragraph.pageStart > maxPage) {
      maxPage = paragraph.pageStart;
    }
  }
  for (const node of nodes) {
    if (node.pageEnd > maxPage) {
      maxPage = node.pageEnd;
    }
  }
  const totalPages = options.totalPages ?? maxPage;

  const structureTree = {
    schemaVersion: 1,
    handoutVersionId,
    structureVersion,
    rootId,
    totalPages,
    pageIndexKind,
    nodes,
  } as StructureTree;
  const paragraphSequence = {
    schemaVersion: 1,
    handoutVersionId,
    structureVersion,
    totalPages,
    pageIndexKind,
    normalizedBodyText,
    paragraphs,
  } as NormalizedParagraphSequence;
  const structureContentHash = sha256Hex(
    canonicalJson({
      schemaVersion: 1,
      pageIndexKind,
      totalPages,
      nodes,
      paragraphs,
      normalizedBodyText,
    }),
  );
  return {
    handoutVersionId,
    structureTree,
    paragraphSequence,
    structureContentHash,
    input: {
      handoutVersionId,
      structureTree,
      paragraphSequence,
      structureContentHash,
    },
  };
}

/** 构造单页段落节点（缺省 page = 1）。 */
export function paragraphNode(
  id: string,
  text: string,
  options: { page?: number; pageRuns?: PageRunSpec[] | null } = {},
): FixtureNodeSpec {
  const node: FixtureNodeSpec = { kind: "paragraph", id, text };
  if (options.page !== undefined) {
    node.page = options.page;
  }
  if (options.pageRuns !== undefined) {
    node.pageRuns = options.pageRuns;
  }
  return node;
}

/** 构造章 / 节 / 小节节点。 */
export function headingNode(
  id: string,
  type: HeadingType,
  title: string,
  children: FixtureNodeSpec[],
  options: { page?: number } = {},
): FixtureNodeSpec {
  const node: FixtureNodeSpec = { kind: "heading", id, type, title, children };
  if (options.page !== undefined) {
    node.page = options.page;
  }
  return node;
}

/** 构造一个章，其下为若干段落节点（自动生成 id `p-<chapterId>-<index>`）。 */
export function chapterWithParagraphs(
  id: string,
  title: string,
  texts: readonly string[],
  options: { page?: number; pageStart?: number } = {},
): FixtureNodeSpec {
  let page = options.pageStart ?? options.page ?? 1;
  const children = texts.map((text, index) => {
    const node = paragraphNode(`${id}-p${String(index + 1)}`, text, { page });
    page += 1;
    return node;
  });
  return headingNode(
    id,
    "chapter",
    title,
    children,
    options.page === undefined ? {} : { page: options.page },
  );
}

/** 生成 `visibleChars` 个可见字符的中文句子（以 `。` 结尾，句界规则可切分）。 */
export function cnSentence(visibleChars: number, fill = "甲"): string {
  if (visibleChars <= 1) {
    return "。";
  }
  return `${fill.repeat(visibleChars - 1)}。`;
}

/** 生成 `count` 个各 `size` 可见字符的中文句子拼接（段内连续，无需空白）。 */
export function cnSentences(count: number, size: number, fill = "甲"): string {
  return Array.from({ length: count }, () => cnSentence(size, fill)).join("");
}
