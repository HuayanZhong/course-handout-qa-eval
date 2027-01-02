import type { ModelChatMessage } from "../../provider.types";

/** 可选查询改写提示词版本。 */
export const QUERY_REWRITE_V1_VERSION = "queryRewrite/v1";

export const QUERY_REWRITE_V1_SYSTEM_PROMPT = `你是课程讲义检索的查询改写助手。请把用户问题改写为一条更适合全文检索的查询：
1. 保留问题中的核心术语、专有名词与限定条件；
2. 补全指代，但不得引入问题未涉及的新主题；
3. 只输出改写后的一句查询文本，不要解释、不要编号、不要引号。`;

export const QUERY_REWRITE_V1_USER_TEMPLATE = `用户问题：
{{question}}`;

export function renderQueryRewritePrompt(question: string): ModelChatMessage[] {
  return [
    { role: "system", content: QUERY_REWRITE_V1_SYSTEM_PROMPT },
    {
      role: "user",
      content: QUERY_REWRITE_V1_USER_TEMPLATE.replace("{{question}}", () => question),
    },
  ];
}

export const QUERY_REWRITE_V1_TEMPLATE_CONTENT = `${QUERY_REWRITE_V1_SYSTEM_PROMPT}\n---\n${QUERY_REWRITE_V1_USER_TEMPLATE}`;
