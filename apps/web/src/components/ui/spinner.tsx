import * as React from "react";
import { LoaderCircle } from "lucide-react";

import { cn } from "@/lib/utils";

/** 加载指示（Shadcn 风格 `Spinner`；配合 `data-icon` / `role="status"` 使用）。 */
function Spinner({
  className,
  ...props
}: React.ComponentProps<typeof LoaderCircle>): React.ReactNode {
  return (
    <LoaderCircle
      role="status"
      aria-label="加载中"
      data-slot="spinner"
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  );
}

export { Spinner };
