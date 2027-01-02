"use client";

import * as React from "react";

import { ErrorState } from "@/components/states/error-state";
import { toDisplayAppError } from "@/lib/app-error-display";

interface ErrorBoundaryProps {
  error: unknown;
  retry: () => void;
}

/**
 * 路由错误边界（FOMA-33 T3 / AC-01）：捕获页面渲染异常，显示可读提示与重试 / 返回，不白屏。
 * 只展示契约错误码 / 通用文案与错误边界 digest（错误标识），不展示堆栈、正文或原始错误对象。
 */
export default function ErrorPage({ error, retry }: ErrorBoundaryProps): React.ReactNode {
  const digest =
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string"
      ? (error as { digest: string }).digest
      : undefined;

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
      <ErrorState
        title="页面出现异常"
        error={error}
        onRetry={retry}
        retryLabel="重试"
        backHref="/handouts"
      />
    </div>
  );
}
