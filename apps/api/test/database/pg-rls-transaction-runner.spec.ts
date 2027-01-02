import { describe, expect, it, vi } from "vitest";

import type { RequestContext } from "../../src/access/request-context";
import {
  createDefaultPgPoolFactory,
  type PgClientLike,
  type PgPoolLike,
} from "../../src/database/pg-pool";
import { PgRlsTransactionRunner } from "../../src/database/pg-rls-transaction-runner";

const CONTEXT: RequestContext = {
  requestId: "11111111-1111-4111-8111-111111111111",
  userId: "22222222-2222-4222-8222-222222222222",
  workspaceId: "aaaaaaaa-0000-4000-8000-000000000001",
  workspaceIds: ["aaaaaaaa-0000-4000-8000-000000000001"],
  roles: ["teacher"],
  claims: {
    sub: "22222222-2222-4222-8222-222222222222",
    workspace_ids: ["aaaaaaaa-0000-4000-8000-000000000001"],
    role: "authenticated",
  },
};

type QueryRow = Record<string, unknown>;

function createFakeClient(options?: { failOn?: string }) {
  const calls: { text: string; values: unknown[] | undefined }[] = [];
  const release = vi.fn<() => void>();
  const query = vi.fn<
    (text: string, values?: unknown[]) => Promise<{ rows: QueryRow[]; rowCount: number | null }>
  >(async (text: string, values?: unknown[]) => {
    calls.push({ text, values });
    if (options?.failOn === text) {
      throw new Error(`simulated failure at ${text}`);
    }
    if (text.startsWith("select set_config")) {
      return { rows: [], rowCount: 1 };
    }
    if (text === "select 1") {
      return { rows: [{ result: 1 }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });
  const client: PgClientLike = {
    query,
    release,
  };
  return { client, calls, release };
}

function createRunner(client: PgClientLike) {
  const end = vi.fn<() => Promise<void>>(async () => undefined);
  const connect = vi.fn<() => Promise<PgClientLike>>(async () => client);
  const poolFactory = vi.fn<() => PgPoolLike>(() => ({ connect, end }));
  const runner = new PgRlsTransactionRunner(poolFactory);
  return { runner, poolFactory, connect, end };
}

describe("PgRlsTransactionRunner", () => {
  it("opens a transaction, sets role and claims locally, runs work, commits and releases", async () => {
    const fake = createFakeClient();
    const { runner, poolFactory } = createRunner(fake.client);

    const result = await runner.run(CONTEXT, async (tx) => {
      const queryResult = await tx.query("select 1", [99]);
      return queryResult.rows[0];
    });

    expect(result).toEqual({ result: 1 });
    expect(poolFactory).toHaveBeenCalledTimes(1);
    expect(fake.calls.map((call) => call.text)).toEqual([
      "begin; set local role authenticated",
      "select set_config('request.jwt.claims', $1, true)",
      "select 1",
      "commit",
    ]);
    expect(fake.calls[1]?.values).toEqual([JSON.stringify(CONTEXT.claims)]);
    expect(fake.calls[2]?.values).toEqual([99]);
    expect(fake.release).toHaveBeenCalledTimes(1);
  });

  it("rolls back and rethrows when work fails", async () => {
    const fake = createFakeClient();
    const { runner } = createRunner(fake.client);

    await expect(
      runner.run(CONTEXT, async () => {
        throw new Error("business failure");
      }),
    ).rejects.toThrow("business failure");

    expect(fake.calls.map((call) => call.text)).toEqual([
      "begin; set local role authenticated",
      "select set_config('request.jwt.claims', $1, true)",
      "rollback",
    ]);
    expect(fake.release).toHaveBeenCalledTimes(1);
  });

  it("keeps the original error when rollback also fails", async () => {
    const fake = createFakeClient({ failOn: "rollback" });
    const { runner } = createRunner(fake.client);

    await expect(
      runner.run(CONTEXT, async () => {
        throw new Error("original failure");
      }),
    ).rejects.toThrow("original failure");

    expect(fake.release).toHaveBeenCalledTimes(1);
  });

  it("creates the pool lazily and ends it on module destroy", async () => {
    const fake = createFakeClient();
    const { runner, poolFactory, end } = createRunner(fake.client);

    expect(poolFactory).not.toHaveBeenCalled();
    await runner.run(CONTEXT, async () => undefined);
    expect(poolFactory).toHaveBeenCalledTimes(1);

    await runner.onModuleDestroy();
    expect(end).toHaveBeenCalledTimes(1);
  });
});

describe("PgRlsTransactionRunner claims scoping", () => {
  it("narrows workspace_ids claim to the request-selected workspace", async () => {
    const fake = createFakeClient();
    const { runner } = createRunner(fake.client);
    const multiWorkspaceContext: RequestContext = {
      ...CONTEXT,
      workspaceId: "aaaaaaaa-0000-4000-8000-000000000001",
      workspaceIds: [
        "aaaaaaaa-0000-4000-8000-000000000001",
        "bbbbbbbb-0000-4000-8000-000000000002",
      ],
      claims: {
        sub: CONTEXT.userId,
        workspace_ids: [
          "aaaaaaaa-0000-4000-8000-000000000001",
          "bbbbbbbb-0000-4000-8000-000000000002",
        ],
        role: "authenticated",
      },
    };

    await runner.run(multiWorkspaceContext, async () => undefined);

    const rawClaims = fake.calls[1]?.values?.[0];
    expect(typeof rawClaims).toBe("string");
    const parsed = JSON.parse(String(rawClaims)) as Record<string, unknown>;
    expect(parsed.workspace_ids).toEqual(["aaaaaaaa-0000-4000-8000-000000000001"]);
    expect(parsed.sub).toBe(CONTEXT.userId);
  });
});

describe("createDefaultPgPoolFactory", () => {
  it("throws lazily when no connection string is injected and ignores process.env", () => {
    const previous = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://env-user:env-pass@127.0.0.1:5432/env";
    try {
      const factory = createDefaultPgPoolFactory();
      expect(() => factory()).toThrow("DATABASE_URL is not configured");
      const nullFactory = createDefaultPgPoolFactory(null);
      expect(() => nullFactory()).toThrow("DATABASE_URL is not configured");
    } finally {
      if (previous === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = previous;
      }
    }
  });

  it("does not create a pool until the factory is called", () => {
    const factory = createDefaultPgPoolFactory("postgresql://user:pass@127.0.0.1:5432/postgres");
    expect(typeof factory).toBe("function");
  });
});
