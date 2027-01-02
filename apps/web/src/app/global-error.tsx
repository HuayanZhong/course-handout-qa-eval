"use client";

import * as React from "react";

import { ErrorState } from "@/components/states/error-state";

import "./globals.css";

interface GlobalErrorProps {
  error: unknown;
  retry: () => void;
}

/** 根布局兜底错误边界（FOMA-33 T3）：独立输出 html/body，不展示堆栈、正文或敏感信息。 */
export default function GlobalError({ error, retry }: GlobalErrorProps): React.ReactNode {
  return (
    <html lang="zh-CN">
      <body>
        <div className="flex min-h-screen items-center justify-center p-6">
          <ErrorState
            title="页面出现异常"
            error={error}
            onRetry={retry}
            retryLabel="重试"
            backHref="/handouts"
          />
        </div>
      </body>
    </html>
  );
}
