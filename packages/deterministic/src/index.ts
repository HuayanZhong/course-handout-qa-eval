export * from "./metrics/outcomes.ts";
export * from "./retrieval/rrf.ts";
export * from "./retrieval/composite.ts";
export * from "./retrieval/top-k.ts";
export * from "./retrieval/tokenizer.ts";
export * from "./citation/normalize.ts";
export * from "./citation/locate.ts";
export * from "./citation/page-map.ts";
export * from "./citation/validate.ts";
export * from "./citation/decide.ts";
export * from "./config/retrieval.ts";
export * from "./config/qa.ts";
export * from "./config/snapshot.ts";
export * from "./text/code-point.ts";
export * from "./config/structure.ts";
export * from "./structure/canonicalize.ts";
export * from "./structure/types.ts";
export * from "./structure/node-id.ts";
// 避免与 `citation/normalize.ts` 的 `normalizeText` 重名：结构侧单行规范化以 `normalizeStructureText` 导出。
export {
  assertPageRunsCoverText,
  normalizePartsWithPages,
  normalizeText as normalizeStructureText,
  normalizeTextWithPages,
  tagCodePointsWithPages,
} from "./structure/normalize-text.ts";
export * from "./structure/content-hash.ts";
export * from "./structure/preview-text.ts";
export * from "./structure/recompute-ranges.ts";
export * from "./structure/build-structure-tree.ts";
export * from "./structure/header-footer-candidates.ts";
export * from "./structure/apply-correction.ts";
