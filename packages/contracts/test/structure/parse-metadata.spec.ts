import { describe, expect, it } from "vitest";

import {
  handoutVersionSummarySchema,
  parseAttemptSchema,
  parseMetadataSchema,
} from "../../src/index";
import { CREATED_AT, FAILED_ATTEMPT, HANDOUT_VERSION_ID, makeSucceededMetadata } from "./fixtures";

describe("parseMetadataSchema", () => {
  it("accepts a succeeded metadata with complete parse fields", () => {
    const parsed = parseMetadataSchema.parse(makeSucceededMetadata());
    expect(parsed.versionStatus).toBe("succeeded");
  });

  it("accepts pending / parsing / failed / cancelled metadata shapes", () => {
    const pending = makeSucceededMetadata({
      versionStatus: "pending",
      totalPages: null,
      pageIndexKind: null,
      parserName: null,
      parserVersion: null,
      structureVersion: null,
      contentHash: null,
      lastParseAttempt: null,
    });
    expect(parseMetadataSchema.safeParse(pending).success).toBe(true);

    const parsing = makeSucceededMetadata({
      versionStatus: "parsing",
      totalPages: null,
      pageIndexKind: null,
      parserName: null,
      parserVersion: null,
      structureVersion: null,
      contentHash: null,
      lastParseAttempt: {
        parseJobId: "job-3",
        startedAt: CREATED_AT,
        durationMs: null,
        status: "running",
        error: null,
        partial: null,
      },
    });
    expect(parseMetadataSchema.safeParse(parsing).success).toBe(true);

    const failed = makeSucceededMetadata({
      versionStatus: "failed",
      totalPages: null,
      pageIndexKind: null,
      parserName: null,
      parserVersion: null,
      structureVersion: null,
      contentHash: null,
      lastParseAttempt: FAILED_ATTEMPT,
    });
    expect(parseMetadataSchema.safeParse(failed).success).toBe(true);

    const cancelled = makeSucceededMetadata({
      versionStatus: "cancelled",
      totalPages: null,
      pageIndexKind: null,
      parserName: null,
      parserVersion: null,
      structureVersion: null,
      contentHash: null,
      lastParseAttempt: {
        parseJobId: "job-4",
        startedAt: CREATED_AT,
        durationMs: 50,
        status: "cancelled",
        error: null,
        partial: null,
      },
    });
    expect(parseMetadataSchema.safeParse(cancelled).success).toBe(true);
  });

  it("rejects inconsistent versionStatus / lastParseAttempt combinations", () => {
    expect(
      parseMetadataSchema.safeParse(
        makeSucceededMetadata({ lastParseAttempt: { ...FAILED_ATTEMPT } }),
      ).success,
    ).toBe(false);
    expect(
      parseMetadataSchema.safeParse(makeSucceededMetadata({ structureVersion: null })).success,
    ).toBe(false);
    expect(
      parseMetadataSchema.safeParse(makeSucceededMetadata({ versionStatus: "pending" })).success,
    ).toBe(false);
    expect(
      parseMetadataSchema.safeParse(
        makeSucceededMetadata({
          versionStatus: "failed",
          lastParseAttempt: { ...FAILED_ATTEMPT, error: null },
        }),
      ).success,
    ).toBe(false);
    expect(
      parseMetadataSchema.safeParse(makeSucceededMetadata({ versionStatus: "cancelled" })).success,
    ).toBe(false);
  });

  it("rejects pageIndexKind inconsistent with format and unsupported schemaVersion", () => {
    expect(
      parseMetadataSchema.safeParse(makeSucceededMetadata({ pageIndexKind: "docx_logical_page" }))
        .success,
    ).toBe(false);
    expect(
      parseMetadataSchema.safeParse(makeSucceededMetadata({ schemaVersion: 2 as 1 })).success,
    ).toBe(false);
  });

  it("rejects malformed sha256 hashes and timestamps", () => {
    expect(
      parseMetadataSchema.safeParse(makeSucceededMetadata({ sourceSha256: "abc" })).success,
    ).toBe(false);
    expect(
      parseMetadataSchema.safeParse(makeSucceededMetadata({ createdAt: "2027-01-01" })).success,
    ).toBe(false);
  });
});

describe("parseAttemptSchema", () => {
  it("rejects running attempts with duration, succeeded attempts with error", () => {
    expect(
      parseAttemptSchema.safeParse({
        parseJobId: "job-1",
        startedAt: CREATED_AT,
        durationMs: 10,
        status: "running",
        error: null,
        partial: null,
      }).success,
    ).toBe(false);
    expect(
      parseAttemptSchema.safeParse({
        parseJobId: "job-1",
        startedAt: CREATED_AT,
        durationMs: 10,
        status: "succeeded",
        error: FAILED_ATTEMPT.error,
        partial: null,
      }).success,
    ).toBe(false);
  });
});

describe("handoutVersionSummarySchema", () => {
  it("requires structureVersion only for succeeded versions", () => {
    const base = {
      schemaVersion: 1 as const,
      handoutVersionId: HANDOUT_VERSION_ID,
      courseId: "course-1",
      handoutId: "handout-1",
      title: "讲义",
      format: "pdf" as const,
      versionStatus: "succeeded" as const,
      structureVersion: 1,
      totalPages: 2,
      pageIndexKind: "pdf_physical" as const,
      localSourceAvailable: true,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    };
    expect(handoutVersionSummarySchema.safeParse(base).success).toBe(true);
    expect(
      handoutVersionSummarySchema.safeParse({
        ...base,
        versionStatus: "failed",
        structureVersion: 1,
      }).success,
    ).toBe(false);
    expect(
      handoutVersionSummarySchema.safeParse({
        ...base,
        versionStatus: "pending",
        structureVersion: null,
      }).success,
    ).toBe(true);
  });
});
