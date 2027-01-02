import * as React from "react";
import { Inbox } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  title: string;
  description?: string;
  /** 引导图标，缺省 `Inbox`。 */
  icon?: LucideIcon;
  /** 引导 CTA（按钮 / 链接），可省略。 */
  action?: React.ReactNode;
  className?: string;
}

/** 空态：说明当前为何没有数据，并提供引导 CTA（`action`）。 */
export function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
  action,
  className,
}: EmptyStateProps): React.ReactNode {
  return (
    <section
      data-state="empty"
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-6 py-10 text-center",
        className,
      )}
    >
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-medium">{title}</h2>
        {description === undefined ? null : (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {action === undefined ? null : (
        <div className="flex flex-wrap justify-center gap-2">{action}</div>
      )}
    </section>
  );
}
