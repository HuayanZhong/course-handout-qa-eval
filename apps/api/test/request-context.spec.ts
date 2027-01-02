import { describe, expect, it } from "vitest";

import { ApiError } from "../src/access/api-error";
import { resolveRequestContext } from "../src/access/request-context";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const WORKSPACE_A = "aaaaaaaa-0000-4000-8000-000000000001";
const WORKSPACE_B = "bbbbbbbb-0000-4000-8000-000000000002";
const WORKSPACE_C = "cccccccc-0000-4000-8000-000000000003";

interface CapturedError {
  isApiError: boolean;
  code?: string;
  status?: number;
}

function captureApiError(fn: () => unknown): CapturedError {
  try {
    fn();
    return { isApiError: false };
  } catch (error) {
    if (error instanceof ApiError) {
      return { isApiError: true, code: error.code, status: error.status };
    }
    return { isApiError: false };
  }
}

const FORBIDDEN_ERROR: CapturedError = { isApiError: true, code: "FORBIDDEN", status: 403 };
const UNAUTHENTICATED_ERROR: CapturedError = {
  isApiError: true,
  code: "UNAUTHENTICATED",
  status: 401,
};

describe("resolveRequestContext", () => {
  it("selects the single workspace for a P0 user", () => {
    const ctx = resolveRequestContext(
      { sub: USER_ID, workspace_ids: [WORKSPACE_A], role: "authenticated" },
      "req-1",
    );
    expect(ctx).toEqual({
      requestId: "req-1",
      userId: USER_ID,
      workspaceId: WORKSPACE_A,
      workspaceIds: [WORKSPACE_A],
      roles: ["authenticated"],
      claims: { sub: USER_ID, workspace_ids: [WORKSPACE_A], role: "authenticated" },
    });
  });

  it("accepts a matching x-workspace-id header for a single workspace", () => {
    const ctx = resolveRequestContext(
      { sub: USER_ID, workspace_ids: [WORKSPACE_A] },
      "req-1",
      WORKSPACE_A,
    );
    expect(ctx.workspaceId).toBe(WORKSPACE_A);
  });

  it("rejects a mismatched header, non-uuid header or cross-workspace selection", () => {
    const claims = { sub: USER_ID, workspace_ids: [WORKSPACE_A] };
    expect(captureApiError(() => resolveRequestContext(claims, "req", WORKSPACE_B))).toEqual(
      FORBIDDEN_ERROR,
    );
    expect(captureApiError(() => resolveRequestContext(claims, "req", "not-a-uuid"))).toEqual(
      FORBIDDEN_ERROR,
    );
  });

  it("requires a valid uuid sub claim", () => {
    expect(
      captureApiError(() => resolveRequestContext({ workspace_ids: [WORKSPACE_A] }, "req")),
    ).toEqual(UNAUTHENTICATED_ERROR);
    expect(
      captureApiError(() =>
        resolveRequestContext({ sub: "user-1", workspace_ids: [WORKSPACE_A] }, "req"),
      ),
    ).toEqual(UNAUTHENTICATED_ERROR);
  });

  it("rejects missing, empty or malformed workspace_ids", () => {
    expect(captureApiError(() => resolveRequestContext({ sub: USER_ID }, "req"))).toEqual(
      FORBIDDEN_ERROR,
    );
    expect(
      captureApiError(() => resolveRequestContext({ sub: USER_ID, workspace_ids: [] }, "req")),
    ).toEqual(FORBIDDEN_ERROR);
    expect(
      captureApiError(() =>
        resolveRequestContext({ sub: USER_ID, workspace_ids: "not-array" }, "req"),
      ),
    ).toEqual(FORBIDDEN_ERROR);
    expect(
      captureApiError(() =>
        resolveRequestContext({ sub: USER_ID, workspace_ids: [WORKSPACE_A, "bad"] }, "req"),
      ),
    ).toEqual(FORBIDDEN_ERROR);
  });

  it("selects a validated header or primary workspace claim when multiple workspaces exist", () => {
    const multiClaims = { sub: USER_ID, workspace_ids: [WORKSPACE_A, WORKSPACE_B] };
    expect(resolveRequestContext(multiClaims, "req", WORKSPACE_B).workspaceId).toBe(WORKSPACE_B);
    expect(captureApiError(() => resolveRequestContext(multiClaims, "req"))).toEqual(
      FORBIDDEN_ERROR,
    );
    expect(captureApiError(() => resolveRequestContext(multiClaims, "req", WORKSPACE_C))).toEqual(
      FORBIDDEN_ERROR,
    );

    const primaryClaims = {
      ...multiClaims,
      primary_workspace_id: WORKSPACE_B,
    };
    expect(resolveRequestContext(primaryClaims, "req").workspaceId).toBe(WORKSPACE_B);
    expect(resolveRequestContext(multiClaims, "req", WORKSPACE_A).workspaceId).toBe(WORKSPACE_A);
  });

  it("rejects an invalid primary workspace claim", () => {
    const claims = {
      sub: USER_ID,
      workspace_ids: [WORKSPACE_A, WORKSPACE_B],
      primary_workspace_id: WORKSPACE_C,
    };
    expect(captureApiError(() => resolveRequestContext(claims, "req"))).toEqual(FORBIDDEN_ERROR);
  });

  it("derives roles from roles array or role string and deduplicates", () => {
    expect(
      resolveRequestContext(
        { sub: USER_ID, workspace_ids: [WORKSPACE_A], roles: ["teacher", "teacher", "researcher"] },
        "req",
      ).roles,
    ).toEqual(["teacher", "researcher"]);
    expect(
      resolveRequestContext({ sub: USER_ID, workspace_ids: [WORKSPACE_A], roles: [1, ""] }, "req")
        .roles,
    ).toEqual([]);
    expect(
      resolveRequestContext({ sub: USER_ID, workspace_ids: [WORKSPACE_A] }, "req").roles,
    ).toEqual([]);
  });
});
