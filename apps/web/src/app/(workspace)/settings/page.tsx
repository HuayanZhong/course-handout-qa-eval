import type { ReactNode } from "react";

import { PlaceholderPage } from "@/features/shell/placeholder-page";

export default function SettingsPage(): ReactNode {
  return (
    <PlaceholderPage
      title="设置"
      description="同步与隐私 / 账号区块。"
      contextHint="切片 3（T9）将接入同步开关（首次开启确认清单 / 关闭提示）与账号状态。"
      planned={[
        "同步与隐私：同步状态、首次开启确认（出域清单与不上传清单）",
        "关闭同步提示「仅停止新的数据出域，不删除云端已同步数据」",
        "账号：登录状态（已登录 / 未登录 / 状态未知）与登录入口",
      ]}
    />
  );
}
