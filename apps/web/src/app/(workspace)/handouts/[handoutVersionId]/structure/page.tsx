import type { ReactNode } from "react";

import { PlaceholderPage } from "@/features/shell/placeholder-page";

interface StructurePageProps {
  params: Promise<{ handoutVersionId: string }>;
}

export default async function StructurePage({ params }: StructurePageProps): Promise<ReactNode> {
  const { handoutVersionId } = await params;
  return (
    <PlaceholderPage
      title="结构校正"
      description="结构树浏览、节点详情、人工校正（调整层级 / 合并误判节点 / 删除页眉页脚）与校正记录。"
      contextHint={`当前讲义版本：${handoutVersionId}`}
      planned={[
        "结构树展开 / 折叠 / 选中与节点详情",
        "调整层级与改挂父节点",
        "合并误判节点（多选与校验）",
        "删除页眉页脚 / 重复文本（预览确认）",
        "人工校正记录面板与结构版本刷新",
      ]}
    />
  );
}
