import fs from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  createStructuredLogger,
  STRUCTURED_LOG_FIELDS,
} from "../src/main/observability/structured-logger.ts";
import { createTestRuntime, importAndParse } from "./helpers.ts";
import type { TestRuntime } from "./helpers.ts";
import { buildDocx, buildPdf } from "./fixtures/documents.ts";
import { expectAppError } from "./test-utils.ts";

let harness: TestRuntime | null = null;

afterEach(async () => {
  if (harness !== null) {
    await harness.cleanup();
    harness = null;
  }
});

const ENVELOPE_FIELDS = new Set(["ts", "level", "event", ...STRUCTURED_LOG_FIELDS]);

describe("privacy & observability", () => {
  it("structured logger keeps only allowlisted fields and redacts paths / long text", () => {
    const lines: string[] = [];
    const logger = createStructuredLogger({
      sink: (line) => lines.push(line),
      now: () => "2027-01-02T00:00:00.000Z",
    });
    logger.info("parse.started", {
      handoutVersionId: "hv-1",
      parseJobId: "pj-1",
      stage: "extracting",
      durationMs: 12,
      // 以下字段不在白名单 / 不应落日志
      ...({
        bodyText: "机密正文内容",
        filePath: "C:\\Users\\secret\\lecture.pdf",
        handoutVersionId2: "x",
        duration: Number.NaN,
      } as Record<string, unknown>),
    } as never);
    logger.warn("import.candidate", {
      errorCode: "IMPORT_REJECTED",
      reasonCode: "C:\\secret\\path",
      errorType: "UNSUPPORTED_FORMAT",
      nodeId: "这是一段很长的正文内容".repeat(20),
    });
    logger.warn("import.candidate", {
      status: "long text with spaces ".repeat(10),
    });
    logger.error("Bad Event Name", { handoutVersionId: "hv-1" });

    expect(lines).toHaveLength(3);
    const first = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    expect(Object.keys(first).every((key) => ENVELOPE_FIELDS.has(key))).toBe(true);
    expect(first).not.toHaveProperty("bodyText");
    expect(first).not.toHaveProperty("filePath");
    expect(first.stage).toBe("extracting");
    expect(first.durationMs).toBe(12);

    const second = JSON.parse(lines[1] ?? "{}") as Record<string, unknown>;
    expect(second.reasonCode).toBe("[redacted]");
    expect(typeof second.nodeId).toBe("string");
    expect((second.nodeId as string).length).toBeLessThanOrEqual(121);
    const third = JSON.parse(lines[2] ?? "{}") as Record<string, unknown>;
    expect(third.status).toBe("[redacted]");
    expect(lines.join("\n")).not.toContain("secret");
    expect(lines.join("\n")).not.toContain("机密正文");
    expect(lines.join("\n")).not.toContain("long text with spaces");
  });

  it("full local workflow logs contain no body text or workspace paths, errors echo no content", async () => {
    harness = await createTestRuntime();
    const secretBody = "SecretBodyContent 机密正文内容";
    const docx = buildDocx([
      { kind: "heading", level: 1, text: "第一章" },
      { kind: "paragraph", text: secretBody },
    ]);
    const file = harness.writeSource("privacy-secret-name.docx", docx);
    const { handoutVersionId } = await importAndParse(harness, file, "隐私讲义");
    const { runtime } = harness;
    const tree = await runtime.store.readTree(handoutVersionId);
    const paragraph = tree.nodes.find((node) => node.text === secretBody);
    const correction = await runtime.correctionService.changeLevel({
      handoutVersionId,
      expectedStructureVersion: 1,
      nodeId: paragraph?.nodeId ?? "missing",
      action: "reparent",
      newParentId: tree.rootId,
    });
    expect(correction.structureVersion).toBe(2);

    harness.saveTarget = path.join(harness.root, "out.json");
    await runtime.exportService.exportJson({ handoutVersionId });

    const allLogs = harness.logs.join("\n");
    expect(allLogs.length).toBeGreaterThan(0);
    for (const line of harness.logs) {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      expect(Object.keys(parsed).every((key) => ENVELOPE_FIELDS.has(key))).toBe(true);
    }
    expect(allLogs).not.toContain(secretBody);
    expect(allLogs).not.toContain("SecretBodyContent");
    expect(allLogs).not.toContain("privacy-secret-name");
    expect(allLogs).not.toContain(harness.root);
    expect(allLogs).not.toContain(harness.workspaceRoot);

    // 领域错误信封不含正文 / 路径 / 文件名
    const missing = await expectAppError(() =>
      runtime.store.readMeta("../../privacy-secret-name.docx"),
    );
    const serialized = JSON.stringify(missing);
    expect(serialized).not.toContain("SecretBodyContent");
    expect(serialized).not.toContain(harness.root);
    expect(serialized).not.toContain("privacy-secret-name.docx");

    const rejection = await expectAppError(() =>
      runtime.correctionService.deleteHeaderFooter({
        handoutVersionId,
        expectedStructureVersion: 2,
        mode: "selected",
        nodeIds: [paragraph?.nodeId ?? "missing"],
      }),
    );
    expect(JSON.stringify(rejection)).not.toContain(secretBody);
  });

  it("desktop sources contain no network / model / Supabase imports and zero fetch calls at runtime", async () => {
    const srcRoot = path.resolve(import.meta.dirname, "../src");
    const files: string[] = [];
    const walk = (directory: string): void => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
          files.push(full);
        }
      }
    };
    walk(srcRoot);
    expect(files.length).toBeGreaterThan(0);
    const forbidden = [
      /from\s+["']node:https?["']/,
      /from\s+["']node:net["']/,
      /from\s+["']node:tls["']/,
      /from\s+["']node:dns["']/,
      /from\s+["']node:dgram["']/,
      /from\s+["']node:http2["']/,
      /from\s+["']node-fetch["']/,
      /from\s+["']axios["']/,
      /from\s+["']@supabase\//,
      /from\s+["'](?:@langchain\/|langchain|openai|@ai-sdk\/)/,
      /\bfetch\s*\(/,
      /\bnew\s+WebSocket\s*\(/,
      /\bXMLHttpRequest\b/,
    ];
    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      for (const pattern of forbidden) {
        expect(content, `${path.relative(srcRoot, file)} matched ${String(pattern)}`).not.toMatch(
          pattern,
        );
      }
    }

    const packageJson = JSON.parse(
      fs.readFileSync(path.resolve(import.meta.dirname, "../package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    expect(Object.keys(packageJson.dependencies).toSorted()).toEqual([
      "@handout/contracts",
      "@handout/deterministic",
      "mammoth",
      "officeparser",
      "pdfjs-dist",
    ]);

    // 运行期零 fetch
    harness = await createTestRuntime();
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error("network blocked");
    }) as typeof fetch;
    try {
      const file = harness.writeSource(
        "offline.pdf",
        buildPdf([[{ size: 12, text: "Offline content." }]]),
      );
      const { handoutVersionId } = await importAndParse(harness, file, "离线讲义");
      harness.saveTarget = path.join(harness.root, "offline.json");
      await harness.runtime.exportService.exportJson({ handoutVersionId });
    } finally {
      globalThis.fetch = originalFetch;
    }
    expect(fetchCalls).toBe(0);
  });
});
