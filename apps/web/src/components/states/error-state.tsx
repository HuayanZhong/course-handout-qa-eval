import * as React from "react";
import Link from "next/link";
import { CircleAlert, LogIn, RefreshCw, ShieldAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { toDisplayAppError } from "@/lib/app-error-display";
import { cn } from "@/lib/utils";

export interface ErrorStateProps {
  /** 任意错误（`AppError` / 未知错误）；未知错误码归一 `UNKNOWN_ERROR`，原始标识不进 DOM。 */
  error: unknown;
  title?: string;
  onRetry?: () => void;
  retryLabel?: string;
  /** 返回入口；默认 `/handouts`，传 `null` 隐藏。 */
  backHref?: string | null;
  className?: string;
}

/**
 * 错误态（AC-04 / SC-A2-2）：
 * - 展示错误码 + 可读文案 + 可操作建议 + 重试 / 返回；
 * - 401（`UNAUTHENTICATED`）提示登录并给登录入口；403（`FORBIDDEN` / `WORKSPACE_ACCESS_DENIED`）提示无权限；
 * - 未知 / 缺失错误码落到通用错误态，不按成功展示，不输出原始标识。
 */
export function ErrorState({
  error,
  title,
  onRetry,
  retryLabel = "重试",
  backHref = "/handouts",
  className,
}: ErrorStateProps): React.ReactNode {
  const display = toDisplayAppError(error);
  const isUnauthenticated = display.code === "UNAUTHENTICATED";
  const isForbidden = display.code === "FORBIDDEN" || display.code === "WORKSPACE_ACCESS_DENIED";
  const resolvedTitle =
    title ?? (isUnauthenticated ? "请先登录" : isForbidden ? "无权限访问" : "加载失败");
  const Icon = isUnauthenticated ? LogIn : isForbidden ? ShieldAlert : CircleAlert;

  return (
    <Card data-state="error" role="alert" className={cn("max-w-xl", className)}>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Icon aria-hidden="true" className="size-5 text-status-danger" />
          <CardTitle>{resolvedTitle}</CardTitle>
        </div>
        <CardDescription>{display.message}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {display.guidance === undefined ? null : (
          <p className="text-muted-foreground">{display.guidance}</p>
        )}
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
          <div className="flex items-center gap-1">
            <dt>错误码：</dt>
            <dd className="font-mono">{display.code}</dd>
          </div>
          {display.requestId === undefined ? null : (
            <div className="flex items-center gap-1">
              <dt>请求标识：</dt>
              <dd className="font-mono">{display.requestId}</dd>
            </div>
          )}
        </dl>
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        {isUnauthenticated ? (
          <Button asChild>
            <Link href="/login">
              <LogIn data-icon="inline-start" />
              前往登录
            </Link>
          </Button>
        ) : null}
        {onRetry === undefined ? null : (
          <Button variant={isUnauthenticated ? "outline" : "default"} onClick={onRetry}>
            <RefreshCw data-icon="inline-start" />
            {retryLabel}
          </Button>
        )}
        {backHref === null ? null : (
          <Button asChild variant="outline">
            <Link href={backHref}>返回讲义工作台</Link>
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
