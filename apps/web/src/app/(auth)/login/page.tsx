import type { ReactNode } from "react";
import Link from "next/link";
import { LogIn } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from "@/components/ui/card";

/** 登录入口（独立布局；登录表单与 BFF 会话接入在切片 3 T9 / P1 认证切片实现）。 */
export default function LoginPage(): ReactNode {
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <div className="flex items-center gap-2">
          <LogIn aria-hidden="true" className="size-5 text-primary" />
          <h1 className="text-lg font-semibold">登录</h1>
        </div>
        <CardDescription>
          登录后可使用云端同步、问答、评测与报告能力；未登录时本地讲义工作台仍可完整使用。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">
          登录表单与 BFF 会话接入在后续切片实现（不直连 Supabase Auth，不将 token 写入浏览器存储）。
        </p>
      </CardContent>
      <CardFooter>
        <Button asChild variant="outline">
          <Link href="/handouts">返回讲义工作台</Link>
        </Button>
      </CardFooter>
    </Card>
  );
}
