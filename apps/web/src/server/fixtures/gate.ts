/**
 * BFF（服务端运行时）fixture 双条件硬门禁（计划 v2 §3.6 / B5）。
 *
 * 与渲染端 `src/adapters/fixture-gate.ts` 同一条件（双向隔离，各自只读本域环境变量）：
 * 仅当 `HANDOUT_FIXTURE_MODE === "1"` 且 `process.env.NODE_ENV !== "production"` 时才返回夹具响应；
 * `next build` / 打包产物（`NODE_ENV=production`）即使误设标志也一律走真实转发，不返回夹具数据。
 */
export const SERVER_FIXTURE_FLAG_VALUE = "1" as const;

export function isServerFixtureMode(
  fixtureFlag: string | undefined = process.env.HANDOUT_FIXTURE_MODE,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  return fixtureFlag === SERVER_FIXTURE_FLAG_VALUE && nodeEnv !== "production";
}
