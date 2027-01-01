import { createChatModel, extractMessageText, toLangChainMessages } from "./chat-client";
import { classifyModelError, ModelCallError } from "./model-error";
import { renderQueryRewritePrompt, resolveQueryRewritePrompt } from "./prompts/registry";
import type {
  ModelRuntimeConfig,
  QueryRewriteCallOptions,
  QueryRewriteProvider,
} from "./provider.types";
import { runWithTimeout } from "./timeout";

/** 查询改写适配器（LangChain.js → DeepSeek OpenAI 兼容接口）。 */
export class LangChainQueryRewriteProvider implements QueryRewriteProvider {
  constructor(private readonly config: ModelRuntimeConfig["deepseek"]) {}

  async rewrite(question: string, options: QueryRewriteCallOptions): Promise<string> {
    if (resolveQueryRewritePrompt(options.promptVersion) === null) {
      throw new ModelCallError("MODEL_UNAVAILABLE", "query_rewrite");
    }
    const controller = new AbortController();
    try {
      const model = createChatModel(this.config, {
        modelVersion: options.modelVersion,
        timeoutMs: options.timeoutMs,
        stage: "query_rewrite",
        temperature: 0,
      });
      const messages = toLangChainMessages(renderQueryRewritePrompt(question));
      const response = await runWithTimeout(
        model.invoke(messages, { signal: controller.signal }),
        options.timeoutMs,
        "query_rewrite",
        () => controller.abort(),
      );
      return extractMessageText(response.content).trim();
    } catch (error) {
      if (error instanceof ModelCallError) {
        throw error;
      }
      throw classifyModelError(error, "query_rewrite");
    }
  }
}
