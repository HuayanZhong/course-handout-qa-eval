import fs from "node:fs";
import path from "node:path";

import { PAGE_INDEX_KIND_BY_FORMAT, documentFormatSchema } from "@handout/contracts";
import type { DocumentFormat } from "@handout/contracts";

import { raiseAppError } from "../errors.ts";

const SAFE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const MAX_ID_LENGTH = 128;

export function isSafeWorkspaceId(value: string): boolean {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_ID_LENGTH &&
    SAFE_ID_PATTERN.test(value)
  );
}

function accessDenied(): never {
  raiseAppError({
    code: "WORKSPACE_ACCESS_DENIED",
    message: "工作区路径访问被拒绝",
    guidance: "请通过受控入口重新操作",
  });
}

/** 受控 ID（candidateId / handoutVersionId 等）只允许安全字符，拒绝 `..`、分隔符与绝对路径。 */
export function assertSafeWorkspaceId(value: string, label = "id"): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_ID_LENGTH ||
    !SAFE_ID_PATTERN.test(value)
  ) {
    accessDenied();
  }
  if (!label) {
    accessDenied();
  }
  return value;
}

export function assertVersionNumber(version: number): number {
  if (!Number.isInteger(version) || version < 1) {
    accessDenied();
  }
  return version;
}

export function assertDocumentFormat(value: string): DocumentFormat {
  const parsed = documentFormatSchema.safeParse(value);
  if (!parsed.success) {
    accessDenied();
  }
  return parsed.data;
}

export function sourceFileName(format: DocumentFormat): string {
  assertDocumentFormat(format);
  return `source.${format}`;
}

export function pageIndexKindForFormat(format: DocumentFormat) {
  return PAGE_INDEX_KIND_BY_FORMAT[format];
}

/**
 * 本地工作区路径构造器：所有路径由受控 ID 拼接，并校验字面路径与真实路径（符号链接）均不越出工作区。
 */
export class WorkspacePaths {
  readonly root: string;

  constructor(root: string) {
    if (root.trim().length === 0) {
      throw new RangeError("workspace root must not be empty");
    }
    this.root = path.resolve(root);
  }

  private assertInside(target: string): string {
    const resolved = path.resolve(target);
    const relative = path.relative(this.root, resolved);
    if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
      accessDenied();
    }
    if (fs.existsSync(this.root)) {
      let probe = resolved;
      while (!fs.existsSync(probe)) {
        const parent = path.dirname(probe);
        if (parent === probe) {
          break;
        }
        probe = parent;
      }
      try {
        const realRoot = fs.realpathSync.native(this.root);
        const realProbe = fs.realpathSync.native(probe);
        const realRelative = path.relative(realRoot, realProbe);
        if (realRelative.startsWith("..") || path.isAbsolute(realRelative)) {
          accessDenied();
        }
        if (probe !== resolved) {
          // 目标尚不存在时，只要最近的已存在祖先在根内即可；路径段本身已受控 ID 校验。
          return resolved;
        }
      } catch {
        accessDenied();
      }
    }
    return resolved;
  }

  join(...segments: string[]): string {
    return this.assertInside(path.join(this.root, ...segments));
  }

  indexFile(): string {
    return this.join("workspace-index.json");
  }

  identityFile(): string {
    return this.join("local-identity.json");
  }

  handoutsRoot(): string {
    return this.join("handouts");
  }

  stagingRoot(): string {
    return this.join("handouts", ".staging");
  }

  stagingDir(candidateId: string): string {
    const id = assertSafeWorkspaceId(candidateId, "candidateId");
    return this.join("handouts", ".staging", id);
  }

  stagingSourcePath(candidateId: string, format: DocumentFormat): string {
    const id = assertSafeWorkspaceId(candidateId, "candidateId");
    const file = sourceFileName(format);
    return this.join("handouts", ".staging", id, file);
  }

  stagingTmpDir(candidateId: string): string {
    const id = assertSafeWorkspaceId(candidateId, "candidateId");
    return this.join("handouts", ".staging", id, "tmp");
  }

  handoutDir(handoutVersionId: string): string {
    const id = assertSafeWorkspaceId(handoutVersionId, "handoutVersionId");
    return this.join("handouts", id);
  }

  metaFile(handoutVersionId: string): string {
    return this.join("handouts", assertSafeWorkspaceId(handoutVersionId), "meta.json");
  }

  sourceFile(handoutVersionId: string, format: DocumentFormat): string {
    const id = assertSafeWorkspaceId(handoutVersionId, "handoutVersionId");
    return this.join("handouts", id, sourceFileName(format));
  }

  treeFile(handoutVersionId: string): string {
    return this.join("handouts", assertSafeWorkspaceId(handoutVersionId), "structure-tree.json");
  }

  paragraphsFile(handoutVersionId: string): string {
    return this.join(
      "handouts",
      assertSafeWorkspaceId(handoutVersionId),
      "normalized-paragraphs.json",
    );
  }

  errorFile(handoutVersionId: string): string {
    return this.join("handouts", assertSafeWorkspaceId(handoutVersionId), "error.json");
  }

  snapshotFile(handoutVersionId: string, version: number): string {
    const id = assertSafeWorkspaceId(handoutVersionId);
    const v = assertVersionNumber(version);
    return this.join("handouts", id, "snapshots", `v${String(v)}.json`);
  }

  correctionFile(handoutVersionId: string, version: number): string {
    const id = assertSafeWorkspaceId(handoutVersionId);
    const v = assertVersionNumber(version);
    return this.join("handouts", id, "corrections", `v${String(v)}.json`);
  }

  correctionsNdjsonFile(handoutVersionId: string): string {
    return this.join("handouts", assertSafeWorkspaceId(handoutVersionId), "corrections.ndjson");
  }

  structureChangeFile(handoutVersionId: string): string {
    return this.join("handouts", assertSafeWorkspaceId(handoutVersionId), "structure-change.json");
  }

  structureChangesNdjsonFile(handoutVersionId: string): string {
    return this.join(
      "handouts",
      assertSafeWorkspaceId(handoutVersionId),
      "structure-changes.ndjson",
    );
  }

  tmpDir(handoutVersionId: string): string {
    return this.join("handouts", assertSafeWorkspaceId(handoutVersionId), "tmp");
  }

  snapshotsDir(handoutVersionId: string): string {
    return this.join("handouts", assertSafeWorkspaceId(handoutVersionId), "snapshots");
  }

  correctionsDir(handoutVersionId: string): string {
    return this.join("handouts", assertSafeWorkspaceId(handoutVersionId), "corrections");
  }
}
