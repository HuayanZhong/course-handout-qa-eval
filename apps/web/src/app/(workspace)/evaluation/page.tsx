import type { ReactNode } from "react";

import { PlaceholderPage } from "@/features/shell/placeholder-page";

export default function EvaluationPage(): ReactNode {
  return (
    <PlaceholderPage
      title="评测"
      description="评测批次列表、进度（SSE / 轮询降级）与创建入口。"
      contextHint="切片 3（T8 / T9）将接入批次列表、SSE 进度与断线降级轮询。"
      planned={[
        "评测批次列表与状态（字段 status）",
        "批次进度 SSE（断开降级为 5s 轮询 / 手动刷新）",
        "创建评测批次入口与创建前校验（缺失清单 detail.missing）",
      ]}
    />
  );
}
