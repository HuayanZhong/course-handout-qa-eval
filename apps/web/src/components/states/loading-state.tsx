import * as React from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export interface LoadingStateProps {
  /** 可读加载文案（默认「加载中…」）。 */
  label?: string;
  /** 骨架行数（默认 3，0 表示不渲染骨架）。 */
  rows?: number;
  className?: string;
}

/** 加载态：`role="status"` + 可见文案 + 骨架占位。 */
export function LoadingState({
  label = "加载中…",
  rows = 3,
  className,
}: LoadingStateProps): React.ReactNode {
  const skeletonRows = Array.from({ length: Math.max(0, rows) }, (_, index) => index);
  return (
    <section
      data-state="loading"
      role="status"
      aria-live="polite"
      className={cn("flex flex-col gap-3 rounded-lg border px-6 py-8", className)}
    >
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner aria-hidden="true" />
        <span>{label}</span>
      </div>
      {skeletonRows.length === 0 ? null : (
        <div className="flex flex-col gap-2">
          {skeletonRows.map((index) => (
            <Skeleton key={index} className="h-4 w-full" />
          ))}
        </div>
      )}
    </section>
  );
}
