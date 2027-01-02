import type { DocumentFormat, ExtractedDocument, SCHEMA_VERSION } from "@handout/contracts";

export interface ParseDocumentOptions {
  signal?: AbortSignal;
  onProgress?: (progress: { processed: number; total: number }) => void;
}

export interface ParseWorkerOutput {
  schemaVersion: typeof SCHEMA_VERSION;
  document: ExtractedDocument;
  pagesWithoutText: number[];
}

export interface ParseWorkerRequest {
  handoutVersionId: string;
  parseJobId: string;
  filePath: string;
  format: DocumentFormat;
  tmpDir: string;
}
