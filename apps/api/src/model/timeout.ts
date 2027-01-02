import { ModelCallError } from "./model-error";
import type { ModelStage } from "./provider.types";

/**
 * 阶段级超时控制（纯运行期工具）：超时后触发 `onTimeout`（用于 abort 底层请求）并抛
 * `ModelCallError("MODEL_TIMEOUT", stage)`；底层 promise 的晚到结果 / 异常被忽略。
 */
export function runWithTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  stage: ModelStage,
  onTimeout?: () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      try {
        onTimeout?.();
      } catch {
        // abort 失败不影响超时结果
      }
      reject(new ModelCallError("MODEL_TIMEOUT", stage));
    }, timeoutMs);

    operation.then(
      (value) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** 可注入的延迟（测试用；默认 setTimeout）。 */
export type SleepFn = (ms: number) => Promise<void>;

export const defaultSleep: SleepFn = (ms) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (typeof timer === "object" && "unref" in timer && typeof timer.unref === "function") {
      timer.unref();
    }
  });
