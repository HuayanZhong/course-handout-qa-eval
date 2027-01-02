import "reflect-metadata";

import {
  Body,
  Controller,
  Get,
  type INestApplication,
  type LoggerService,
  Post,
  Req,
} from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { errorEnvelopeSchema, type AppError } from "@handout/contracts";

import { ApiError } from "../src/access/api-error";
import {
  type AuthTokenVerifier,
  AUTH_TOKEN_VERIFIER,
  type VerifiedAuthClaims,
} from "../src/access/auth-token-verifier";
import { HealthController } from "../src/access/health.controller";
import { RedactedLoggingInterceptor } from "../src/access/redacted-logging.interceptor";
import { getRequestContext } from "../src/access/request-context";
import { SupabaseAuthGuard } from "../src/access/supabase-auth.guard";
import { UnifiedExceptionFilter } from "../src/access/unified-exception.filter";
import { ZodValidationPipe } from "../src/access/zod-validation.pipe";

function parseError(body: unknown): AppError {
  return errorEnvelopeSchema.parse(body).error;
}

const USER_ID = "11111111-1111-4111-8111-111111111111";
const WORKSPACE_A = "aaaaaaaa-0000-4000-8000-000000000001";
const WORKSPACE_B = "bbbbbbbb-0000-4000-8000-000000000002";

const bodySchema = z.object({ question: z.string().trim().min(1) }).strict();

@Controller("probe")
class ProbeController {
  @Get("me")
  me(@Req() req: object): { userId?: string; workspaceId?: string; requestId?: string } {
    const context = getRequestContext(req);
    return {
      userId: context?.userId,
      workspaceId: context?.workspaceId,
      requestId: context?.requestId,
    };
  }

  @Post("validate")
  validate(@Body(new ZodValidationPipe(bodySchema)) body: { question: string }): {
    question: string;
  } {
    return body;
  }

  @Get("model-timeout")
  modelTimeout(): never {
    throw new ApiError("MODEL_TIMEOUT");
  }

  @Get("unknown")
  unknown(): never {
    throw new Error("sensitive-upstream-detail sk-should-not-leak");
  }
}

const tokensByValue = new Map<string, VerifiedAuthClaims>([
  ["token-a", { claims: { sub: USER_ID, workspace_ids: [WORKSPACE_A], roles: ["teacher"] } }],
  [
    "token-multi",
    { claims: { sub: USER_ID, workspace_ids: [WORKSPACE_A, WORKSPACE_B], role: "authenticated" } },
  ],
  [
    "token-primary",
    {
      claims: {
        sub: USER_ID,
        workspace_ids: [WORKSPACE_A, WORKSPACE_B],
        primary_workspace_id: WORKSPACE_B,
      },
    },
  ],
]);

const verifiedTokens: string[] = [];
const capturedLogs: { level: string; message: unknown }[] = [];

const captureLogger: LoggerService = {
  log: (message: unknown) => {
    capturedLogs.push({ level: "log", message });
  },
  error: (message: unknown) => {
    capturedLogs.push({ level: "error", message });
  },
  warn: (message: unknown) => {
    capturedLogs.push({ level: "warn", message });
  },
  debug: (message: unknown) => {
    capturedLogs.push({ level: "debug", message });
  },
  verbose: (message: unknown) => {
    capturedLogs.push({ level: "verbose", message });
  },
};

function collectAccessLogs(): Record<string, unknown>[] {
  const entries: Record<string, unknown>[] = [];
  for (const item of capturedLogs) {
    if (item.level !== "log" || typeof item.message !== "string") {
      continue;
    }
    if (!item.message.startsWith('{"requestId"')) {
      continue;
    }
    entries.push(JSON.parse(item.message) as Record<string, unknown>);
  }
  return entries;
}

function collectErrorLogs(): unknown[][] {
  return capturedLogs.filter((item) => item.level === "error").map((item) => [item.message]);
}

describe("access layer integration", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const verifier: AuthTokenVerifier = {
      verify: async (token: string) => {
        verifiedTokens.push(token);
        return tokensByValue.get(token) ?? null;
      },
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController, ProbeController],
      providers: [
        { provide: AUTH_TOKEN_VERIFIER, useValue: verifier },
        { provide: APP_GUARD, useClass: SupabaseAuthGuard },
        { provide: APP_INTERCEPTOR, useClass: RedactedLoggingInterceptor },
        { provide: APP_FILTER, useClass: UnifiedExceptionFilter },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useLogger(captureLogger);
    await app.init();
  });

  beforeEach(() => {
    verifiedTokens.length = 0;
    capturedLogs.length = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  it("GET /health is public and does not call the verifier or database", async () => {
    const response = await request(app.getHttpServer()).get("/health").expect(200);
    expect(response.body).toEqual({ status: "ok", service: "api" });
    expect(verifiedTokens).toHaveLength(0);
  });

  it("rejects missing / malformed / invalid tokens with { error: AppError } UNAUTHENTICATED", async () => {
    const missing = await request(app.getHttpServer()).get("/probe/me").expect(401);
    const missingBody = parseError(missing.body);
    expect(missingBody.code).toBe("UNAUTHENTICATED");
    expect(missingBody.retryable).toBe(false);
    expect(missingBody.requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(verifiedTokens).toHaveLength(0);

    await request(app.getHttpServer())
      .get("/probe/me")
      .set("Authorization", "Basic abc")
      .expect(401);

    const invalid = await request(app.getHttpServer())
      .get("/probe/me")
      .set("Authorization", "Bearer bad-token")
      .expect(401);
    expect(parseError(invalid.body).code).toBe("UNAUTHENTICATED");
    expect(verifiedTokens).toEqual(["bad-token"]);
  });

  it("verifies token and exposes RequestContext with server-generated requestId", async () => {
    const providedRequestId = "99999999-9999-4999-8999-999999999999";
    const response = await request(app.getHttpServer())
      .get("/probe/me")
      .set("Authorization", "Bearer token-a")
      .set("x-request-id", providedRequestId)
      .set("x-workspace-id", WORKSPACE_A)
      .expect(200);
    expect(response.body).toMatchObject({ userId: USER_ID, workspaceId: WORKSPACE_A });
    expect(response.body.requestId).not.toBe(providedRequestId);
    expect(response.body.requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it("selects multi-workspace via header or primary claim and rejects other workspaces", async () => {
    const viaHeader = await request(app.getHttpServer())
      .get("/probe/me")
      .set("Authorization", "Bearer token-multi")
      .set("x-workspace-id", WORKSPACE_B)
      .expect(200);
    expect(viaHeader.body.workspaceId).toBe(WORKSPACE_B);

    const noHeader = await request(app.getHttpServer())
      .get("/probe/me")
      .set("Authorization", "Bearer token-multi")
      .expect(403);
    expect(parseError(noHeader.body).code).toBe("FORBIDDEN");

    const otherWorkspace = await request(app.getHttpServer())
      .get("/probe/me")
      .set("Authorization", "Bearer token-multi")
      .set("x-workspace-id", "cccccccc-0000-4000-8000-000000000003")
      .expect(403);
    expect(parseError(otherWorkspace.body).code).toBe("FORBIDDEN");

    const viaPrimary = await request(app.getHttpServer())
      .get("/probe/me")
      .set("Authorization", "Bearer token-primary")
      .expect(200);
    expect(viaPrimary.body.workspaceId).toBe(WORKSPACE_B);
  });

  it("maps validation failures to VALIDATION_ERROR envelope without echoing input", async () => {
    const secretQuestion = "讲义原文敏感问题不应被日志记录";
    const invalid = await request(app.getHttpServer())
      .post("/probe/validate")
      .set("Authorization", "Bearer token-a")
      .send({ question: "", extraSecret: "should-not-appear" })
      .expect(400);
    const body = parseError(invalid.body);
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.retryable).toBe(false);
    expect(body.requestId).toBeTruthy();
    expect(body.detail).toEqual({ field: "question" });
    expect(JSON.stringify(invalid.body)).not.toContain("should-not-appear");
    expect(JSON.stringify(invalid.body)).not.toContain(secretQuestion);

    const logs = collectAccessLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      route: "/probe/validate",
      status: 400,
      errorCode: "VALIDATION_ERROR",
    });
    expect(JSON.stringify(logs)).not.toContain("should-not-appear");
    expect(JSON.stringify(logs)).not.toContain(secretQuestion);
  });

  it("returns business ApiError codes with mapped HTTP status", async () => {
    const response = await request(app.getHttpServer())
      .get("/probe/model-timeout")
      .set("Authorization", "Bearer token-a")
      .expect(504);
    const body = parseError(response.body);
    expect(body.code).toBe("MODEL_TIMEOUT");
    expect(body.message).toBe("模型响应超时");
    expect(body.retryable).toBe(true);
    expect(body.requestId).toBeTruthy();
  });

  it("maps unexpected errors to INTERNAL_ERROR without leaking details", async () => {
    const response = await request(app.getHttpServer())
      .get("/probe/unknown")
      .set("Authorization", "Bearer token-a")
      .expect(500);
    const body = parseError(response.body);
    expect(body.code).toBe("INTERNAL_ERROR");
    expect(body.message).toBe("服务内部错误");
    expect(body.retryable).toBe(false);
    expect(body.requestId).toBeTruthy();
    expect(JSON.stringify(response.body)).not.toContain("sensitive-upstream-detail");
    expect(JSON.stringify(response.body)).not.toContain("sk-should-not-leak");

    const errorCalls = JSON.stringify(collectErrorLogs());
    expect(errorCalls).toContain("INTERNAL_ERROR");
    expect(errorCalls).not.toContain("sensitive-upstream-detail");
    expect(errorCalls).not.toContain("sk-should-not-leak");
  });

  it("logs only whitelisted access fields and never authorization or question text", async () => {
    const question = "讲义原文中的问题文本";
    await request(app.getHttpServer())
      .post("/probe/validate")
      .set("Authorization", "Bearer token-a")
      .send({ question })
      .expect(201);

    const logs = collectAccessLogs();
    expect(logs).toHaveLength(1);
    const entry = logs[0]!;
    expect(Object.keys(entry).toSorted()).toEqual(
      ["latency", "requestId", "route", "status", "userId"].toSorted(),
    );
    expect(entry).toMatchObject({
      route: "/probe/validate",
      status: 201,
      userId: USER_ID,
    });
    expect(typeof entry.latency).toBe("number");
    const serialized = JSON.stringify(logs);
    expect(serialized).not.toContain("token-a");
    expect(serialized).not.toContain("Bearer");
    expect(serialized).not.toContain(question);
    expect(serialized).not.toContain("authorization");
  });

  it("logs public /health requests without userId", async () => {
    await request(app.getHttpServer()).get("/health").expect(200);
    const logs = collectAccessLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ route: "/health", status: 200 });
    expect(logs[0]).not.toHaveProperty("userId");
    expect(JSON.stringify(logs)).not.toContain("Authorization");
  });
});
