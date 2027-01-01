import { qaConfigSnapshotSchema, type QaConfig, type RetrievalConfig } from "@handout/contracts";
import { buildDefaultQaConfig, buildDefaultRetrievalConfig } from "@handout/deterministic";

/** 测试用：合并默认值并按契约快照 schema 解析出合法检索配置。 */
export function defaultRetrievalConfig(
  overrides: Record<string, unknown> = {},
  qaOverrides: Record<string, unknown> = {},
): RetrievalConfig {
  const retrievalRaw = buildDefaultRetrievalConfig(overrides);
  const qaRaw = buildDefaultQaConfig(qaOverrides);
  if (retrievalRaw.queryRewriteEnabled === true) {
    qaRaw.queryRewriteModelVersion ??= "deepseek-v4.1-flash";
    qaRaw.queryRewritePromptVersion ??= "queryRewrite/v1";
  }
  const parsed = qaConfigSnapshotSchema.parse({
    retrieval: retrievalRaw,
    qa: qaRaw,
  });
  return parsed.retrieval;
}

/** 测试用：合并默认值并按契约快照 schema 解析出合法问答配置。 */
export function defaultQaConfig(overrides: Record<string, unknown> = {}): QaConfig {
  const parsed = qaConfigSnapshotSchema.parse({
    retrieval: buildDefaultRetrievalConfig(),
    qa: buildDefaultQaConfig(overrides),
  });
  return parsed.qa;
}
