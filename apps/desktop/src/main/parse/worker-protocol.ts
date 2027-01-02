import type { ParseErrorType } from "@handout/contracts";

import type { ParseWorkerOutput, ParseWorkerRequest } from "./parse-types.ts";

export interface WorkerProgressMessage {
  type: "progress";
  processed: number;
  total: number;
}

export interface WorkerResultMessage {
  type: "result";
  output: ParseWorkerOutput;
}

export interface WorkerErrorMessage {
  type: "error";
  errorType: ParseErrorType;
}

export interface WorkerCancelledMessage {
  type: "cancelled";
}

export type WorkerToMainMessage =
  | WorkerProgressMessage
  | WorkerResultMessage
  | WorkerErrorMessage
  | WorkerCancelledMessage;

export interface MainToWorkerMessage {
  type: "parse";
  request: ParseWorkerRequest;
}

export function isMainToWorkerMessage(value: unknown): value is MainToWorkerMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { type?: unknown }).type === "parse" &&
    typeof (value as { request?: unknown }).request === "object"
  );
}

export function isWorkerToMainMessage(value: unknown): value is WorkerToMainMessage {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const type = (value as { type?: unknown }).type;
  return type === "progress" || type === "result" || type === "error" || type === "cancelled";
}
