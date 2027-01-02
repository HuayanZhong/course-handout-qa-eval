/**
 * 渲染端 fixture 双条件硬门禁（计划 v2 §3.6 / B5）。
 *
 * 只有同时满足以下两个条件才允许进入 fixture（占位 / 示例数据）模式：
 * 1. 构建标志 `NEXT_PUBLIC_HANDOUT_FIXTURE_MODE === "1"`（`next dev` / 打包默认不设置）；
 * 2. `process.env.NODE_ENV !== "production"`（`next build` / 打包产物即使误设标志也一律走真实适配器）。
 *
 * `process.env.NEXT_PUBLIC_HANDOUT_FIXTURE_MODE` 与 `process.env.NODE_ENV` 必须保持静态成员访问，
 * 以便 Next.js 在构建期内联；不得通过动态键读取（否则生产包可能漏判）。
 */
export const FIXTURE_FLAG_VALUE = "1" as const;

export function isRendererFixtureMode(
  fixtureFlag: string | undefined = process.env.NEXT_PUBLIC_HANDOUT_FIXTURE_MODE,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  return fixtureFlag === FIXTURE_FLAG_VALUE && nodeEnv !== "production";
}
