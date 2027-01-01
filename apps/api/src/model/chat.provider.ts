import { OutputParserException } from "@langchain/core/output_parsers";

import { createChatModel, toLangChainMessages } from "./chat-client";
import { classifyModelError, ModelCallError } from "./model-error";
import type { ChatProvider, GenerateStructuredInput, ModelRuntimeConfig } from "./provider.types";
import { runWithTimeout } from "./timeout";

function isOutputParserError(error: unknown): boolean {
  if (error instanceof OutputParserException) {
    return true;
  }
  if (error === null || typeof error !== "object") {
    return false;
  }
  const record = error as Record<string, unknown>;
  if (record.name === "OutputParserException") {
    return true;
  }
  return typeof record.llmOutput === "string";
}

/**
 * 模型已返回但无法解析 / 不符合 Schema 时，返回可被确定性 `validateModelOutput` 判为
 * `schema_invalid` 的原始值（不归 `MODEL_UNAVAILABLE`，进入重生成路径，架构师 C8-3）。
 */
function extractUnparsedOutput(error: unknown): unknown {
  if (error !== null && typeof error === "object") {
    const llmOutput = (error as Record<string, unknown>).llmOutput;
    if (typeof llmOutput === "string") {
      try {
        return JSON.parse(llmOutput) as unknown;
      } catch {
        return llmOutput;
      }
    }
  }
  return null;
}

/**
 * LangChain.js 结构化输出适配器（DeepSeek OpenAI 兼容接口，`jsonMode`）。
 * LangChain 负责调用与结构化输出解析；严格 Zod 校验由 `@handout/deterministic` 的
 * `validateModelOutput` 二次执行（唯一事实来源）。
 */
export class LangChainChatProvider implements ChatProvider {
  constructor(private readonly config: ModelRuntimeConfig["deepseek"]) {}

  async generateStructured(input: GenerateStructuredInput): Promise<unknown> {
    const controller = new AbortController();
    try {
      const model = createChatModel(
        this.config,
        {
          modelVersion: input.modelVersion,
          timeoutMs: input.timeoutMs,
          stage: input.stage,
          temperature: 0,
        },
      );
      const structured = model.withStructuredOutput(
        input.schema as unknown as Record<string, unknown>,
        { method: "jsonMode", name: "qa_output" },
      );
      const messages = toLangChainMessages(input.messages);
      const result = await runWithTimeout(
        structured.invoke(messages, { signal: controller.signal }),
        input.timeoutMs,
        input.stage,
        () => controller.abort(),
      );
      return result as unknown;
    } catch (error) {
      if (error instanceof ModelCallError) {
        throw error;
      }
      if (isOutputParserError(error)) {
        return extractUnparsedOutput(error);
      }
      throw classifyModelError(error, input.stage);
    }
  }
}
