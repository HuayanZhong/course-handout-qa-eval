import type { ReactNode } from "react";

import { PlaceholderPage } from "@/features/shell/placeholder-page";

interface ReportBatchPageProps {
  params: Promise<{ batchId: string }>;
}

export default async function ReportBatchPage({
  params,
}: ReportBatchPageProps): Promise<ReactNode> {
  const { batchId } = await params;
  return (
    <PlaceholderPage
      title="单批次分析报告"
      description="报告汇总、8 项指标、维度与错误类型筛选、下钻题项与 PNG / CSV 导出。"
      contextHint={`当前评测批次：${batchId}`}
      planned={[
        "报告汇总与指标卡（样本量、均值、置信区间；缺失显示「未提供」）",
        "维度汇总与五类错误类型（ECharts 封装 + PNG / CSV 导出）",
        "下钻到具体评测题项与引用片段",
        "各态接入（未就绪 / 加载 / 错误 / 401 / 403 / 同步关闭 / 未登录）",
      ]}
    />
  );
}
