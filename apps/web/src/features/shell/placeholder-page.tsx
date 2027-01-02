import * as React from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export interface PlaceholderPageProps {
  title: string;
  description: string;
  /** 后续切片将实现的能力要点。 */
  planned: readonly string[];
  /** 路径参数 / 查询参数提示（如当前讲义版本或评测批次 ID）。 */
  contextHint?: string;
}

/**
 * 路由占位页（FOMA-33 切片 2）：仅呈现页面标题与后续切片计划，
 * 页面内容（列表、操作、五态接入）在切片 3 的 T4～T9 实现。
 */
export function PlaceholderPage({
  title,
  description,
  planned,
  contextHint,
}: PlaceholderPageProps): React.ReactNode {
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-semibold">{title}</h2>
        <Badge variant="outline">占位页面</Badge>
      </div>
      <p className="text-sm text-muted-foreground">{description}</p>
      {contextHint === undefined ? null : (
        <p className="rounded-md bg-muted px-3 py-2 font-mono text-xs text-muted-foreground">
          {contextHint}
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">将在后续切片实现</CardTitle>
          <CardDescription>本页面内容、交互与五态接入在 FOMA-33 切片 3 交付。</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="list-disc pl-5 text-sm text-muted-foreground">
            {planned.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
