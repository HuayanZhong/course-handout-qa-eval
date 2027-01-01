import type { ReactNode } from "react";

export default function HomePage(): ReactNode {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-4 p-8">
      <h1 className="text-2xl font-semibold">课程讲义问答与评估系统</h1>
      <p className="text-muted-foreground text-sm">
        脚手架已就绪：页面运行于 Electron 渲染进程，后端能力经本机 BFF 转发至 NestJS。
      </p>
    </main>
  );
}
