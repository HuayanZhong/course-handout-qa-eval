import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { evalBatchProgressSchema, type EvalBatchProgress } from "@handout/contracts";

import {
  BATCH_PROGRESS_EVENT_NAME,
  SSE_HEARTBEAT_FRAME,
  bridgeRealtimeToSse,
  createSseResponse,
  encodeSseEvent,
} from "../../src/server/sse/realtime-bridge";
import { RouteError } from "../../src/server/http";

import { parseSseFrame } from "./helpers";

const PROGRESS = {
  batchId: "b6666666-6666-4666-8666-666666666602",
  status: "running" as const,
  processed: 4,
  total: 10,
  updatedAt: "2027-01-01T10:05:00.000Z",
};

function catchRouteError(promise: Promise<unknown>): Promise<RouteError> {
  return promise.then(
    () => {
      throw new Error("expected RouteError rejection, but promise resolved");
    },
    (error: unknown) => {
      expect(error).toBeInstanceOf(RouteError);
      return error as RouteError;
    },
  );
}

beforeEach(() => {
  vi.stubEnv("API_BASE_URL", "");
  vi.stubEnv("HANDOUT_FIXTURE_MODE", "");
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("SSE 编码与心跳", () => {
  it("encodeSseEvent 输出 event + 单行 JSON data + 空行结尾", () => {
    expect(encodeSseEvent("batch-progress", PROGRESS)).toBe(
      `event: batch-progress\ndata: ${JSON.stringify(PROGRESS)}\n\n`,
    );
    expect(SSE_HEARTBEAT_FRAME).toBe(": heartbeat\n\n");
    // 数据中的换行会被 JSON 转义为字面量 \n，不会破坏 SSE 帧边界
    const encoded = encodeSseEvent("batch-progress", { text: "line1\nline2" });
    expect(encoded.split("\n\n")).toHaveLength(2);
    expect(encoded).toContain("\\n");
  });

  it("subscribe 推送事件、15s 心跳、取消后清理订阅与定时器", async () => {
    vi.useFakeTimers();
    let emit: ((payload: EvalBatchProgress) => void) | undefined;
    const cleanup = vi.fn<() => void>();
    const response = createSseResponse({
      eventName: BATCH_PROGRESS_EVENT_NAME,
      subscribe: (callback) => {
        emit = callback;
        return cleanup;
      },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/event-stream; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Accel-Buffering")).toBe("no");
    const reader = response.body?.getReader();
    expect(reader).toBeDefined();
    const decoder = new TextDecoder();

    emit?.(evalBatchProgressSchema.parse(PROGRESS));
    const first = await reader!.read();
    expect(first.done).toBe(false);
    const firstFrame = decoder.decode(first.value);
    expect(firstFrame).toBe(encodeSseEvent("batch-progress", PROGRESS));
    expect(parseSseFrame(firstFrame.trimEnd())).toEqual({
      event: "batch-progress",
      data: PROGRESS,
    });

    await vi.advanceTimersByTimeAsync(15_000);
    const heartbeat = await reader!.read();
    expect(decoder.decode(heartbeat.value)).toBe(SSE_HEARTBEAT_FRAME);

    await reader!.cancel();
    expect(cleanup).toHaveBeenCalledTimes(1);

    // 取消后不再产生心跳 / 写入
    await vi.advanceTimersByTimeAsync(60_000);
    const afterCancel = await reader!.read();
    expect(afterCancel.done).toBe(true);
  });

  it("AbortSignal 中止时关闭流并清理订阅", async () => {
    const controller = new AbortController();
    const cleanup = vi.fn<() => void>();
    const response = createSseResponse({
      eventName: BATCH_PROGRESS_EVENT_NAME,
      signal: controller.signal,
      subscribe: () => cleanup,
    });
    const reader = response.body!.getReader();
    controller.abort();
    const result = await reader.read();
    expect(result.done).toBe(true);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("未配置 API_BASE_URL 时 bridgeRealtimeToSse 抛 NOT_IMPLEMENTED（由路由层转错误信封）", async () => {
    const error = await catchRouteError(bridgeRealtimeToSse());
    expect(error.appError.code).toBe("NOT_IMPLEMENTED");
    expect(error.appError.retryable).toBe(false);
  });

  it("配置 API_BASE_URL 后 bridgeRealtimeToSse 转发上游 batch-progress 帧并过滤非法载荷", async () => {
    vi.stubEnv("API_BASE_URL", "http://api.internal:3000");
    const encoder = new TextEncoder();
    const upstreamBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            `event: batch-progress\ndata: ${JSON.stringify(PROGRESS)}\n\nevent: batch-progress\ndata: {"not":"valid"}\n\n`,
          ),
        );
        controller.close();
      },
    });
    const fetchSpy = vi.fn<typeof fetch>(async () => new Response(upstreamBody, { status: 200 }));
    const response = await bridgeRealtimeToSse({ fetchImpl: fetchSpy });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/event-stream; charset=utf-8");

    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    const { value } = await reader.read();
    const frame = decoder.decode(value);
    expect(frame).toBe(encodeSseEvent("batch-progress", PROGRESS));
    await reader.cancel();

    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe("http://api.internal:3000/evaluation/batches/events");
    expect(init?.headers).toMatchObject({ Accept: "text/event-stream" });
  });
});
