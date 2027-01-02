import type { ReactNode } from "react";

import { PlaceholderPage } from "@/features/shell/placeholder-page";

export default function QaPage(): ReactNode {
  return (
    <PlaceholderPage
      title="问答"
      description="基于当前讲义版本的交互提问：回答、结论—引用对、引用原文定位与结果状态 outcome。"
      contextHint="切片 3（T7）将接入云端能力门控、提问与防重、引用展示与原文定位（含 R4 降级）。"
      planned={[
        "云端能力门控（同步开关 / 在线 / 登录 / 版本同步与索引）与零业务请求",
        "提问、回答与结论—引用对（citationId = 片段编号，无 chunkId）",
        "outcome 四值展示与「讲义未覆盖」提示",
        "引用原文定位（source:locate 四状态）与 R4 降级文案",
      ]}
    />
  );
}
