import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type { DesktopConfigOverrides } from "../src/main/config.ts";
import { createStructuredLogger } from "../src/main/observability/structured-logger.ts";
import { createDesktopRuntime } from "../src/main/runtime.ts";
import type { DesktopRuntime } from "../src/main/runtime.ts";
import type { ParseExecutor } from "../src/main/parse/worker-host.ts";
import type { WorkspaceHooks } from "../src/main/workspace/workspace-store.ts";

export interface TestRuntimeOptions {
  configOverrides?: DesktopConfigOverrides;
  executor?: ParseExecutor;
  hooks?: WorkspaceHooks;
  now?: () => string;
}

export interface TestRuntime {
  runtime: DesktopRuntime;
  root: string;
  workspaceRoot: string;
  sourceDir: string;
  logs: string[];
  openPathCalls: string[];
  openPathError: string;
  saveTarget: string | null;
  setPickPath(filePath: string | null): void;
  writeSource(name: string, content: Buffer | string): string;
  cleanup(): Promise<void>;
}

export async function createTestRuntime(options: TestRuntimeOptions = {}): Promise<TestRuntime> {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "handout-desktop-test-"));
  const workspaceRoot = path.join(root, "workspace");
  const sourceDir = path.join(root, "sources");
  await fs.promises.mkdir(sourceDir, { recursive: true });

  let tick = 0;
  const now =
    options.now ?? (() => new Date(Date.UTC(2027, 0, 2, 0, 0, 0) + tick++ * 1000).toISOString());

  const logs: string[] = [];
  const logger = createStructuredLogger({
    sink: (line) => {
      logs.push(line);
    },
    now,
  });

  let pickPath: string | null = null;
  let saveTarget: string | null = null;
  let openPathError = "";
  const openPathCalls: string[] = [];

  const runtime = createDesktopRuntime({
    workspaceRoot,
    logger,
    now,
    pickFileDialog: async () => pickPath,
    saveJsonDialog: async () => saveTarget,
    openPath: async (filePath) => {
      openPathCalls.push(filePath);
      return openPathError;
    },
    ...(options.configOverrides !== undefined ? { configOverrides: options.configOverrides } : {}),
    ...(options.executor !== undefined ? { executor: options.executor } : {}),
    ...(options.hooks !== undefined ? { hooks: options.hooks } : {}),
  });
  await runtime.ensureReady();

  return {
    runtime,
    root,
    workspaceRoot,
    sourceDir,
    logs,
    openPathCalls,
    get openPathError() {
      return openPathError;
    },
    set openPathError(value: string) {
      openPathError = value;
    },
    get saveTarget() {
      return saveTarget;
    },
    set saveTarget(value: string | null) {
      saveTarget = value;
    },
    setPickPath(filePath: string | null) {
      pickPath = filePath;
    },
    writeSource(name: string, content: Buffer | string): string {
      const filePath = path.join(sourceDir, name);
      fs.writeFileSync(filePath, content);
      return filePath;
    },
    async cleanup(): Promise<void> {
      await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    },
  };
}

export async function importAndParse(
  harness: TestRuntime,
  filePath: string,
  title = "测试讲义",
  parseOptions: { timeoutMs?: number } = {},
): Promise<{ handoutVersionId: string; courseId: string; handoutId: string }> {
  harness.setPickPath(filePath);
  const picked = await harness.runtime.importService.pickFile();
  const imported = await harness.runtime.importService.importCandidate({
    candidateId: picked.candidateId,
    title,
  });
  await harness.runtime.parseService.startParse({ handoutVersionId: imported.handoutVersionId });
  if (parseOptions.timeoutMs !== undefined) {
    const deadline = Date.now() + parseOptions.timeoutMs;
    while (Date.now() < deadline) {
      const meta = await harness.runtime.store.readMeta(imported.handoutVersionId);
      if (meta.versionStatus !== "parsing") {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  } else {
    await harness.runtime.parseService.waitForParseCompletion(imported.handoutVersionId);
  }
  return {
    handoutVersionId: imported.handoutVersionId,
    courseId: imported.courseId,
    handoutId: imported.handoutId,
  };
}
