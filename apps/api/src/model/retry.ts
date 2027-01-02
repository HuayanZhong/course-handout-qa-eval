import { classifyModelError, ModelCallError } from "./model-error";
import type { ModelStage } from "./provider.types";
import { defaultSleep, type SleepFn } from "./timeout";

export interface ModelRetryPolicy {
  /** 0 = 不重试；1 = 仅对连接失败 / 5xx 最多重试 1 次（架构师 C8-3 / F-17）。 */
  maxTransportRetries: 0 | 1;
  transportRetryBackoffMs: number;
}

export interface ExecuteModelCallInput<T> {
  stage: ModelStage;
  policy: ModelRetryPolicy;
  execute: (attempt: number) => Promise<T>;
  /** 每次实际发起请求前回调（用于累计 `modelAttemptCount`，含失败尝试）。 */
  onAttempt?: (attempt: number) => void;
  sleep?: SleepFn;
}

export interface ExecuteModelCallResult<T> {
  value: T;
  /** 实际发起的模型请求次数（含重试）。 */
  attempts: number;
}

/**
 * 执行一次模型逻辑调用：统一做错误分类，并按策略做**传输级**重试
 * （仅 `transportRetryable` 的连接失败 / 5xx；不对超时、429、4xx、解析失败重试）。
 */
export async function executeModelCall<T>(
  input: ExecuteModelCallInput<T>,
): Promise<ExecuteModelCallResult<T>> {
  const sleep = input.sleep ?? defaultSleep;
  const maxAttempts = 1 + input.policy.maxTransportRetries;
  let attempt = 0;

  for (;;) {
    attempt += 1;
    input.onAttempt?.(attempt);
    try {
      const value = await input.execute(attempt);
      return { value, attempts: attempt };
    } catch (error) {
      const classified = classifyModelError(error, input.stage);
      const canRetry = classified.transportRetryable && attempt < maxAttempts;
      if (!canRetry) {
        throw classified;
      }
      await sleep(input.policy.transportRetryBackoffMs);
    }
  }
}

/** 由配置快照字段构造重试策略（`qa.maxTransportRetries` / `qa.transportRetryBackoffMs`）。 */
export function retryPolicyFromConfig(config: {
  maxTransportRetries: 0 | 1;
  transportRetryBackoffMs: number;
}): ModelRetryPolicy {
  return {
    maxTransportRetries: config.maxTransportRetries,
    transportRetryBackoffMs: config.transportRetryBackoffMs,
  };
}

export { ModelCallError };
