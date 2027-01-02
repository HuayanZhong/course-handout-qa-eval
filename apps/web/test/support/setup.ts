import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

/**
 * 测试公共 setup（FOMA-33 T2 测试基建）：
 * - 每个用例结束后卸载 `@testing-library/react` 渲染的组件，避免 jsdom 测试间状态泄漏；
 * - 不注册全局 DOM / 浏览器 API 之外的东西；Node 环境测试下 cleanup 为空操作。
 */
afterEach(() => {
  cleanup();
});
