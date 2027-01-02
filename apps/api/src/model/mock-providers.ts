import { ModelCallError } from "./model-error";
import type {
  ChatModelStage,
  ChatProvider,
  EmbeddingCallOptions,
  EmbeddingProvider,
  GenerateStructuredInput,
  ModelStage,
  QueryRewriteCallOptions,
  QueryRewriteProvider,
  RerankCallOptions,
  RerankDocument,
  RerankProvider,
  RerankResult,
} from "./provider.types";
import { defaultSleep, type SleepFn } from "./timeout";

/** 单次脚本化模型行为（可注入结果 / 异常 / 延迟；测试不触网、不用真实密钥）。 */
export interface ScriptedBehavior<T> {
  value?: T;
  error?: Error;
  delayMs?: number;
}

async function runScripted<T>(
  behavior: ScriptedBehavior<T>,
  timeoutMs: number,
  stage: ModelStage,
  sleep: SleepFn,
): Promise<T> {
  const delayMs = behavior.delayMs ?? 0;
  if (delayMs > timeoutMs) {
    // 模拟响应超过阶段超时阈值：等待至超时后返回 MODEL_TIMEOUT。
    await sleep(timeoutMs);
    throw new ModelCallError("MODEL_TIMEOUT", stage);
  }
  if (delayMs > 0) {
    await sleep(delayMs);
  }
  if (behavior.error !== undefined) {
    throw behavior.error;
  }
  return behavior.value as T;
}

function nextBehavior<T>(
  script: readonly ScriptedBehavior<T>[],
  index: number,
  fallback: ScriptedBehavior<T> | undefined,
): ScriptedBehavior<T> | undefined {
  return script[index] ?? fallback;
}

/** 确定性合成向量（固定 1024 维；仅测试 / mock 使用）。 */
export function deterministicEmbedding(seed: string, dimension = 1024): number[] {
  let hash = 0;
  for (const char of seed) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 1000003;
  }
  return Array.from({ length: dimension }, (_, index) => (((hash + index * 17) % 1000) + 1) / 1000);
}

export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly calls: { text: string; options: EmbeddingCallOptions }[] = [];
  readonly batchCalls: { texts: string[]; options: EmbeddingCallOptions }[] = [];
  private index = 0;

  constructor(
    private readonly script: readonly ScriptedBehavior<number[]>[] = [],
    private readonly fallback?: ScriptedBehavior<number[]> | ((text: string) => number[]),
    private readonly sleep: SleepFn = defaultSleep,
  ) {}

  private async embedOne(text: string, options: EmbeddingCallOptions): Promise<number[]> {
    const entry = this.script[this.index];
    this.index += 1;
    const behavior =
      entry ??
      (typeof this.fallback === "function" ? { value: this.fallback(text) } : this.fallback);
    if (behavior === undefined) {
      throw new ModelCallError("MODEL_UNAVAILABLE", "embedding");
    }
    return runScripted(behavior, options.timeoutMs, "embedding", this.sleep);
  }

  async embedQuery(text: string, options: EmbeddingCallOptions): Promise<number[]> {
    this.calls.push({ text, options });
    return this.embedOne(text, options);
  }

  async embedDocuments(
    texts: readonly string[],
    options: EmbeddingCallOptions,
  ): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }
    this.batchCalls.push({ texts: [...texts], options });
    const vectors: number[][] = [];
    for (const text of texts) {
      vectors.push(await this.embedOne(text, options));
    }
    return vectors;
  }
}

export class MockRerankProvider implements RerankProvider {
  readonly calls: {
    query: string;
    documents: readonly RerankDocument[];
    options: RerankCallOptions;
  }[] = [];
  private index = 0;

  constructor(
    private readonly script: readonly ScriptedBehavior<RerankResult[]>[] = [],
    private readonly fallback?: ScriptedBehavior<RerankResult[]>,
    private readonly sleep: SleepFn = defaultSleep,
  ) {}

  async rerank(
    query: string,
    documents: readonly RerankDocument[],
    options: RerankCallOptions,
  ): Promise<RerankResult[]> {
    this.calls.push({ query, documents, options });
    const behavior = nextBehavior(this.script, this.index, this.fallback);
    this.index += 1;
    if (behavior === undefined) {
      throw new ModelCallError("MODEL_UNAVAILABLE", "rerank");
    }
    return runScripted(behavior, options.timeoutMs, "rerank", this.sleep);
  }
}

/** 按阶段脚本化（支持度初判 / 忠实度 / 生成 / 重生成各自独立序列；未配置阶段回退到通用脚本）。 */
export type ChatStageScripts = Partial<
  Record<ChatModelStage, readonly ScriptedBehavior<unknown>[]>
>;

export class MockChatProvider implements ChatProvider {
  readonly calls: GenerateStructuredInput[] = [];
  private index = 0;
  private readonly stageIndexes = new Map<ChatModelStage, number>();

  constructor(
    private readonly script: readonly ScriptedBehavior<unknown>[] = [],
    private readonly fallback?: ScriptedBehavior<unknown>,
    private readonly sleep: SleepFn = defaultSleep,
    private readonly stageScripts: ChatStageScripts = {},
  ) {}

  async generateStructured(input: GenerateStructuredInput): Promise<unknown> {
    this.calls.push(input);
    const stageScript = this.stageScripts[input.stage];
    let behavior: ScriptedBehavior<unknown> | undefined;
    if (stageScript !== undefined) {
      const stageIndex = this.stageIndexes.get(input.stage) ?? 0;
      this.stageIndexes.set(input.stage, stageIndex + 1);
      behavior = nextBehavior(stageScript, stageIndex, this.fallback);
    } else {
      behavior = nextBehavior(this.script, this.index, this.fallback);
      this.index += 1;
    }
    if (behavior === undefined) {
      throw new ModelCallError("MODEL_UNAVAILABLE", input.stage);
    }
    return runScripted(behavior, input.timeoutMs, input.stage, this.sleep);
  }
}

export class MockQueryRewriteProvider implements QueryRewriteProvider {
  readonly calls: { question: string; options: QueryRewriteCallOptions }[] = [];
  private index = 0;

  constructor(
    private readonly script: readonly ScriptedBehavior<string>[] = [],
    private readonly fallback?: ScriptedBehavior<string>,
    private readonly sleep: SleepFn = defaultSleep,
  ) {}

  async rewrite(question: string, options: QueryRewriteCallOptions): Promise<string> {
    this.calls.push({ question, options });
    const behavior = nextBehavior(this.script, this.index, this.fallback);
    this.index += 1;
    if (behavior === undefined) {
      throw new ModelCallError("MODEL_UNAVAILABLE", "query_rewrite");
    }
    return runScripted(behavior, options.timeoutMs, "query_rewrite", this.sleep);
  }
}
