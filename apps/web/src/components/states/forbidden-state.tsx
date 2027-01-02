import * as React from "react";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface ForbiddenStateProps {
  title?: string;
  description?: string;
  backHref?: string | null;
  className?: string;
}

/** 无权限态（403：`FORBIDDEN` / `WORKSPACE_ACCESS_DENIED`）：说明原因并给出返回入口。 */
export function ForbiddenState({
  title = "无权限访问",
  description = "当前账号无权访问该资源，请确认登录账号的工作区权限，或联系管理员。",
  backHref = "/handouts",
  className,
}: ForbiddenStateProps): React.ReactNode {
  return (
    <Card data-state="forbidden" role="alert" className={cn("max-w-xl", className)}>
      <CardHeader>
        <div className="flex items-center gap-2">
          <ShieldAlert aria-hidden="true" className="size-5 text-status-warning" />
          <CardTitle>{title}</CardTitle>
        </div>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">
          可切换到有权限的账号后重试；本地讲义与解析结果仍保存在本机工作区。
        </p>
      </CardContent>
      {backHref === null ? null : (
        <CardFooter>
          <Button asChild variant="outline">
            <Link href={backHref}>返回讲义工作台</Link>
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}
