import type { ReactNode } from "react";

import { PlaceholderPage } from "@/features/shell/placeholder-page";

export default function KnowledgeBasePage(): ReactNode {
  return (
    <PlaceholderPage
      title="知识库视图"
      description="只读结构树与节点状态（同步状态 / 索引状态 / 解析就绪）。"
      contextHint="切片 3（T6）将展示本地与云端状态合并、展示范围提示与状态筛选。"
      planned={[
        "只读结构树 + 节点状态标签（同步 / 索引 / 解析）",
        "本地与云端状态合并与展示范围提示",
        "未知状态显示「未知状态」，不误报已同步 / 已就绪",
        "服务异常时提示并可刷新",
      ]}
    />
  );
}
