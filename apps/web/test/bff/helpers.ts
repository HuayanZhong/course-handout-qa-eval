import { expect } from "vitest";

import { errorEnvelopeSchema, type AppError } from "@handout/contracts";

export const BFF_BASE_URL = "http://localhost:3000";
export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface JsonRequestInit {
  method?: string;
  body?: unknown;
  rawBody?: string;
}

export function jsonRequest(path: string, init: JsonRequestInit = {}): Request {
  const headers: Record<string, string> = {};
  let body: string | undefined;
  if (init.rawBody !== undefined) {
    body = init.rawBody;
    headers["Content-Type"] = "application/json";
  } else if (init.body !== undefined) {
    body = JSON.stringify(init.body);
    headers["Content-Type"] = "application/json";
  }
  return new Request(`${BFF_BASE_URL}${path}`, {
    method: init.method ?? (body === undefined ? "GET" : "POST"),
    headers,
    ...(body === undefined ? {} : { body }),
  });
}

/** 断言错误响应：状态码 + `{ error: AppError }` 信封 + 必带 `requestId` + `Cache-Control: no-store`。 */
export async function expectErrorEnvelope(
  response: Response,
  expectedStatus: number,
  expectedCode: string,
): Promise<AppError> {
  expect(response.status).toBe(expectedStatus);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const parsed = errorEnvelopeSchema.parse(await response.json());
  expect(parsed.error.code).toBe(expectedCode);
  expect(parsed.error.requestId).toMatch(UUID_PATTERN);
  return parsed.error;
}

export interface ParseSchema<T> {
  parse(input: unknown): T;
}

/** 断言成功 JSON 响应：状态码 + `Cache-Control: no-store` + 契约 schema 校验。 */
export async function expectJson<T>(
  response: Response,
  schema: ParseSchema<T>,
  expectedStatus = 200,
): Promise<T> {
  expect(response.status).toBe(expectedStatus);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return schema.parse(await response.json());
}

export function parseSseFrame(frame: string): { event: string; data: unknown } {
  const lines = frame.split("\n");
  const eventLine = lines.find((line) => line.startsWith("event: "));
  const dataLine = lines.find((line) => line.startsWith("data: "));
  if (eventLine === undefined || dataLine === undefined) {
    throw new Error(`invalid SSE frame: ${JSON.stringify(frame)}`);
  }
  return {
    event: eventLine.slice("event: ".length),
    data: JSON.parse(dataLine.slice("data: ".length)) as unknown,
  };
}
