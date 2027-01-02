// 必须最先求值：Electron utilityProcess 下使 pdfjs 走 Node 路径。
import "./pdfjs-node-shim.ts";

import { parseDocumentToExtracted } from "./parse-document.ts";
import { classifyParseFailure } from "./parse-errors.ts";
import type { ParseWorkerRequest } from "./parse-types.ts";
import { isMainToWorkerMessage, type WorkerToMainMessage } from "./worker-protocol.ts";

interface ParentPortLike {
  postMessage(message: unknown): void;
  on(event: "message", listener: (event: { data: unknown }) => void): void;
}

const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort;

function post(message: WorkerToMainMessage): void {
  // Electron utilityProcess parentPort 不是 window 消息端口，无需 targetOrigin。
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  parentPort?.postMessage(message);
}

async function handleParse(request: ParseWorkerRequest): Promise<void> {
  try {
    const output = await parseDocumentToExtracted(
      { filePath: request.filePath, format: request.format, tmpDir: request.tmpDir },
      {
        onProgress: (progress) => {
          post({ type: "progress", processed: progress.processed, total: progress.total });
        },
      },
    );
    post({ type: "result", output });
  } catch (error) {
    const failure = classifyParseFailure(error, false);
    if (failure.kind === "cancelled") {
      post({ type: "cancelled" });
    } else if (failure.kind === "error") {
      post({ type: "error", errorType: failure.errorType });
    } else {
      post({ type: "error", errorType: "PARSE_INTERNAL_ERROR" });
    }
  }
}

if (parentPort !== undefined) {
  parentPort.on("message", (event) => {
    if (isMainToWorkerMessage(event.data)) {
      void handleParse(event.data.request);
    }
  });
}
