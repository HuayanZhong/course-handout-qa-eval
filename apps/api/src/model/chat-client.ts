import { HumanMessage, SystemMessage, type BaseMessage } from "@langchain/core/messages";
import { ChatOpenAI } from "@langchain/openai";

import { buildModelHeaders } from "./model-config";
import { ModelCallError } from "./model-error";
import type { ModelChatMessage, ModelRuntimeConfig, ModelStage } from "./provider.types";

export interface ChatModelOptions {
  modelVersion: string;
  timeoutMs: number;
  stage: ModelStage;
  temperature?: number;
}

/**
 * 构造 LangChain.js 聊天客户端（OpenCode Go OpenAI 兼容端点；携带 `x-opencode-session` 与自定义 UA）。
 * - `maxRetries: 0`：关闭 SDK / LangChain 层隐式重试，重试只由 `executeModelCall` 按策略控制；
 * - `timeout`：SDK 级超时兜底（外层 `runWithTimeout` 仍会强制阶段超时）；
 * - 密钥只从运行时配置注入，不进入日志 / trace。
 */
export function createChatModel(
  config: ModelRuntimeConfig["chat"],
  options: ChatModelOptions,
): ChatOpenAI {
  if (config.apiKey === null) {
    throw new ModelCallError("MODEL_UNAVAILABLE", options.stage);
  }
  return new ChatOpenAI({
    apiKey: config.apiKey,
    model: options.modelVersion,
    temperature: options.temperature ?? 0,
    maxRetries: 0,
    timeout: options.timeoutMs,
    configuration: {
      baseURL: config.baseURL,
      defaultHeaders: buildModelHeaders(config.sessionId, config.userAgent),
    },
  });
}

export function toLangChainMessages(messages: readonly ModelChatMessage[]): BaseMessage[] {
  return messages.map((message) =>
    message.role === "system"
      ? new SystemMessage(message.content)
      : new HumanMessage(message.content),
  );
}

/** 从 LangChain 消息 content（字符串或文本块数组）提取纯文本。 */
export function extractMessageText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const block of content) {
      if (typeof block === "string") {
        parts.push(block);
        continue;
      }
      if (block !== null && typeof block === "object") {
        const record = block as Record<string, unknown>;
        if (typeof record.text === "string") {
          parts.push(record.text);
        }
      }
    }
    return parts.join("");
  }
  return "";
}
