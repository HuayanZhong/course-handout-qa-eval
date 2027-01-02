/**
 * 查询参数解析辅助（纯函数；BFF 路由与前端页面共用）：
 * 数字参数只在严格整数字面量时转换为 number，其余原样交给 Zod 校验并返回 `VALIDATION_ERROR`。
 */

export function parseIntegerParam(value: string | null | undefined): number | string | undefined {
  if (value === null || value === undefined || value === "") {
    return undefined;
  }
  return /^-?\d+$/.test(value) ? Number(value) : value;
}

/** 只读取白名单键的非空查询参数（忽略未声明键，避免把未知参数透传到上游）。 */
export function readQueryParams(
  searchParams: URLSearchParams,
  keys: readonly string[],
): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const key of keys) {
    const value = searchParams.get(key);
    if (value !== null && value !== "") {
      record[key] = value;
    }
  }
  return record;
}
