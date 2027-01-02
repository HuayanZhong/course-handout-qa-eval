import type { ReactNode } from "react";

import { PlaceholderPage } from "@/features/shell/placeholder-page";

export default function HandoutsPage(): ReactNode {
  return (
    <PlaceholderPage
      title="讲义工作台"
      description="课程 / 讲义 / 讲义版本列表与讲义导入入口。"
      contextHint="切片 3（T4）将接入课程列表、新建课程与受控 IPC 导入流程（handout:pickFile / handout:import）。"
      planned={[
        "课程 / 讲义 / 版本列表与新建课程（空名 / 重名校验）",
        "导入讲义（仅经受控 IPC，不读盘、不触网）",
        "解析状态 versionStatus 与失败分类提示",
        "版本状态（同步 / 索引 / 本地原件）与结构校正、问答、知识库入口",
      ]}
    />
  );
}
