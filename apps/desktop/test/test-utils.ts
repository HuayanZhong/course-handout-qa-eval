import { expect } from "vitest";

/** 断言异步操作抛出 AppErrorException 并返回其错误信封。 */
export async function expectAppError(
  operation: Promise<unknown> | (() => Promise<unknown>),
): Promise<{ code: string; detail?: Record<string, unknown>; message: string }> {
  try {
    await (typeof operation === "function" ? operation() : operation);
  } catch (error) {
    const candidate = error as {
      appError?: { code: string; detail?: Record<string, unknown>; message: string };
    };
    expect(candidate.appError, "expected AppErrorException").toBeDefined();
    return candidate.appError as {
      code: string;
      detail?: Record<string, unknown>;
      message: string;
    };
  }
  throw new Error("expected operation to reject with AppErrorException");
}
