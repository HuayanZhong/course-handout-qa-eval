import type { ExtractedDocument } from "@handout/contracts";

export interface ParseDocumentOptions {
  signal?: AbortSignal;
  onProgress?: (progress: { processed: number; total: number }) => void;
}

export interface ParseWorkerOutput {
  schemaVersion: 1;
  document: ExtractedDocument;
  pagesWithoutText: number[];
}

export interface ParseWorkerRequest {
  handoutVersionId: string;
  parseJobId: string;
  filePath: string;
  format: "pdf" | "pptx" | "docx";
  tmpDir: string;
}
