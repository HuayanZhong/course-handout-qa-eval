import type { ReactNode } from "react";
import Link from "next/link";
import { FileQuestion } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from "@/components/ui/card";

/** 404 页面（FOMA-33 T3 / AC-01）：未知路径显示 404 与返回入口。 */
export default function NotFoundPage(): ReactNode {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2">
            <FileQuestion aria-hidden="true" className="size-5 text-muted-foreground" />
            <h1 className="text-lg font-semibold">404 · 页面不存在</h1>
          </div>
          <CardDescription>请求的页面不存在或已被移除，请检查地址是否正确。</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">可返回讲义工作台继续操作。</p>
        </CardContent>
        <CardFooter>
          <Button asChild>
            <Link href="/handouts">返回讲义工作台</Link>
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
