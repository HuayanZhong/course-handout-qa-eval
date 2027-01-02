import type { ReactNode } from "react";

import { PlaceholderPage } from "@/features/shell/placeholder-page";

export default function ReportsPage(): ReactNode {
  return (
    <PlaceholderPage
      title="报告"
      description="单批次可视化分析报告入口。"
      contextHint="切片 3（T8）将接入报告汇总、维度汇总、错误类型与下钻题项。"
      planned={[
        "按批次进入单批次分析报告",
        "8 项指标（0–1 比例经 format.ts 转百分比展示）与置信区间",
        "维度汇总与五类错误类型统计",
        "下钻题项列表与详情",
      ]}
    />
  );
}
