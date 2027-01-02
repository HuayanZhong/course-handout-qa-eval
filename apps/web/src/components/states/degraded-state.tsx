import * as React from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface DegradedStateProps {
  title?: string;
  /** 降级原因（必填，写明为什么降级）。 */
  reason: string;
  /** 下一步建议（写明用户可以做什么）。 */
  suggestion?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

/** 降级态：明确写明降级原因与下一步，不把降级展示为正常成功（如 R4 原文定位降级）。 */
export function DegradedState({
  title = "功能降级",
  reason,
  suggestion = "可稍后重试，或检查本机原件与同步状态后再次操作。",
  onRetry,
  retryLabel = "重试",
  className,
}: DegradedStateProps): React.ReactNode {
  return (
    <div data-state="degraded" className={cn("flex flex-col gap-2", className)}>
      <Alert className="border-status-warning/40 bg-status-warning/5">
        <TriangleAlert aria-hidden="true" className="text-status-warning" />
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>
          <p>{reason}</p>
          <p>下一步：{suggestion}</p>
        </AlertDescription>
      </Alert>
      {onRetry === undefined ? null : (
        <div>
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw data-icon="inline-start" />
            {retryLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
