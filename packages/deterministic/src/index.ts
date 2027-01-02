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
export * from "./text/visible-chars.ts";
export * from "./text/grapheme.ts";
export * from "./config/chunking.ts";
export { sha256Bytes, sha256HexBytes, utf8Encode } from "./citation/sha256.ts";
// 根出口的 `sha256Hex` 由 `structure/content-hash.ts`（FOMA-30）导出；切分侧同名实现以别名导出，
// 避免 `export *` 歧义（模块内部仍直接从 `citation/sha256.ts` 引用）。
export { sha256Hex as chunkSha256Hex } from "./citation/sha256.ts";
export * from "./citation/chunk-id.ts";
export * from "./split/sentence.ts";
export * from "./split/oversize-split.ts";
export * from "./split/balance.ts";
export * from "./split/page-spans.ts";
export * from "./split/chunk-stats.ts";
export * from "./split/stale.ts";
export * from "./split/chunk-engine.ts";
export * from "./config/diff.ts";
export * from "./config/experiment.ts";
export * from "./dataset/issue-mapping.ts";
export * from "./dataset/csv.ts";
export * from "./dataset/hash.ts";
export * from "./dataset/gold-evidence.ts";
export * from "./dataset/annotations.ts";
export * from "./dataset/import.ts";
export * from "./dataset/manifest.ts";
export * from "./dataset/support-annotations.ts";
