/**
 * SSE 编码与 Realtime → SSE 桥接（FOMA-33 计划 v2 §3.3 / §3.7；T10）。
 *
 * - SSE 帧格式：`event: batch-progress\ndata: <JSON>\n\n`；心跳 `: heartbeat\n\n` 每 15s；
 * - 只转发批次计数状态（`batchId` / `status` / `processed` / `total`），不推问题 / 答案 / 讲义原文；
 * - 连接关闭 / 请求中止时清理心跳定时器与上游订阅；
 * - P1 真实桥接以 BFF 会话 JWT 订阅 NestJS 私有频道（经 BFF 转发，不直连 Supabase Realtime）；
 *   未配置 `API_BASE_URL` 时返回 `NOT_IMPLEMENTED` 错误信封（客户端按计划 §3.6 降级轮询）。
 */
import { evalBatchProgressSchema, type EvalBatchProgress } from "@handout/contracts";

import { getBffSession } from "../auth/session";
import { NEST_API_ROUTES, resolveApiBaseUrl } from "../forward";
import { createAppError, RouteError } from "../http";

export const SSE_HEARTBEAT_INTERVAL_MS = 15_000;
export const SSE_HEARTBEAT_FRAME = ": heartbeat\n\n";
export const BATCH_PROGRESS_EVENT_NAME = "batch-progress";

/** 编码单个 SSE 事件帧（`data` 为 JSON 单行，避免换行破坏帧边界）。 */
export function encodeSseEvent(eventName: string, data: unknown): string {
  return `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
}

export interface SseStreamOptions<T> {
  eventName: string;
  /** 订阅上游事件源：回调 `emit` 推送事件；返回取消订阅函数。 */
  subscribe: (emit: (payload: T) => void) => () => void;
  heartbeatIntervalMs?: number;
  signal?: AbortSignal;
  /** 首帧注释（可选，便于客户端确认连接已建立）。 */
  initialComment?: string;
}

/** 构造 `text/event-stream` 响应：统一 `Cache-Control: no-store`、心跳与资源清理。 */
export function createSseResponse<T>(options: SseStreamOptions<T>): Response {
  const encoder = new TextEncoder();
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? SSE_HEARTBEAT_INTERVAL_MS;
  let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  let cleanupSubscription: (() => void) | undefined;
  let closed = false;

  const close = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    if (heartbeatTimer !== undefined) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = undefined;
    }
    const cleanup = cleanupSubscription;
    cleanupSubscription = undefined;
    if (cleanup !== undefined) {
      try {
        cleanup();
      } catch {
        // 忽略取消订阅异常，确保流仍能关闭。
      }
    }
    options.signal?.removeEventListener("abort", handleAbort);
    try {
      streamController?.close();
    } catch {
      // 流已被取消 / 关闭时忽略。
    }
  };

  const handleAbort = (): void => {
    close();
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      streamController = controller;
      const write = (frame: string): void => {
        if (closed) {
          return;
        }
        try {
          controller.enqueue(encoder.encode(frame));
        } catch {
          close();
        }
      };
      if (options.signal?.aborted === true) {
        close();
        return;
      }
      options.signal?.addEventListener("abort", handleAbort, { once: true });
      if (options.initialComment !== undefined) {
        write(`: ${options.initialComment}\n\n`);
      }
      heartbeatTimer = setInterval(() => {
        write(SSE_HEARTBEAT_FRAME);
      }, heartbeatIntervalMs);
      cleanupSubscription = options.subscribe((payload) => {
        write(encodeSseEvent(options.eventName, payload));
      });
    },
    cancel() {
      close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

export interface RealtimeBridgeOptions {
  signal?: AbortSignal;
  heartbeatIntervalMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * P1 骨架：经 NestJS SSE 源转发 `batch-progress` 事件（仅计数状态）。
 * 未配置 `API_BASE_URL` 时抛 `RouteError(NOT_IMPLEMENTED)`（路由层转为错误信封）。
 */
export async function bridgeRealtimeToSse(options: RealtimeBridgeOptions = {}): Promise<Response> {
  const baseUrl = resolveApiBaseUrl();
  if (baseUrl === null) {
    throw new RouteError(
      createAppError("NOT_IMPLEMENTED", {
        message: "实时进度服务尚未接入（未配置 API_BASE_URL）",
        guidance: "请在本机服务端环境配置 API_BASE_URL 后重试，或由客户端降级为定时轮询",
      }),
    );
  }
  const { accessToken } = await getBffSession();
  const fetchImpl = options.fetchImpl ?? fetch;
  const url = `${baseUrl}${NEST_API_ROUTES.evaluationEvents()}`;

  return createSseResponse<EvalBatchProgress>({
    eventName: BATCH_PROGRESS_EVENT_NAME,
    heartbeatIntervalMs: options.heartbeatIntervalMs,
    signal: options.signal,
    subscribe: (emit) => {
      const controller = new AbortController();
      let cancelled = false;
      const abortUpstream = (): void => {
        cancelled = true;
        controller.abort();
      };
      options.signal?.addEventListener("abort", abortUpstream, { once: true });

      const pump = async (): Promise<void> => {
        try {
          const headers: Record<string, string> = { Accept: "text/event-stream" };
          if (accessToken !== null) {
            headers.Authorization = `Bearer ${accessToken}`;
          }
          const response = await fetchImpl(url, {
            method: "GET",
            headers,
            signal: controller.signal,
          });
          if (!response.ok || response.body === null) {
            return;
          }
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          for (;;) {
            if (cancelled) {
              break;
            }
            const { done, value } = await reader.read();
            if (done) {
              break;
            }
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split("\n\n");
            buffer = frames.pop() ?? "";
            for (const frame of frames) {
              const dataLine = frame.split("\n").find((line) => line.startsWith("data:"));
              if (dataLine === undefined) {
                continue;
              }
              try {
                const parsed = evalBatchProgressSchema.safeParse(
                  JSON.parse(dataLine.slice("data:".length).trim()) as unknown,
                );
                if (parsed.success) {
                  emit(parsed.data);
                }
              } catch {
                // 忽略无法解析的上游帧（非契约载荷不转发给客户端）。
              }
            }
          }
        } catch {
          // 上游断开：连接保持心跳直到客户端断开，客户端侧按计划 §3.6 降级轮询。
        } finally {
          options.signal?.removeEventListener("abort", abortUpstream);
        }
      };
      void pump();
      return () => {
        cancelled = true;
        controller.abort();
      };
    },
  });
}
