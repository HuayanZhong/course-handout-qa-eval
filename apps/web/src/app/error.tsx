"use client";

import * as React from "react";

import { ErrorState } from "@/components/states/error-state";
import { readStringField, toDisplayAppError } from "@/lib/app-error-display";

interface ErrorBoundaryProps {
  error: unknown;
  retry: () => void;
}

/**
 * 路由错误边界（FOMA-33 T3 / AC-01）：捕获页面渲染异常，显示可读提示与重试 / 返回，不白屏。
 * Next.js 16 错误边界传入 `{ error, reset, retry }`（见 node_modules/next/dist/docs error.md 与运行时 error-boundary），
 * 这里使用推荐的 `retry()` 重新拉取并渲染；只展示契约错误码 / 通用文案与错误边界 digest，不展示堆栈、正文或原始错误对象。
 */
export default function ErrorPage({ error, retry }: ErrorBoundaryProps): React.ReactNode {
  const digest = readStringField(error, "digest");

  React.useEffect(() => {
    const display = toDisplayAppError(error);
    console.error(
      JSON.stringify({
        event: "render.error",
        errorCode: display.code,
        ...(digest === undefined ? {} : { digest }),
      }),
    );
  }, [error, digest]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <ErrorState title="页面出现异常" error={error} onRetry={retry} />
    </div>
  );
}
