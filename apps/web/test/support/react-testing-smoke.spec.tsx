// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { describe, expect, it } from "vitest";

function Counter(): ReactNode {
  const [count, setCount] = useState(0);
  return (
    <button type="button" onClick={() => setCount((value) => value + 1)}>
      count:{count}
    </button>
  );
}

describe("Vitest + jsdom + @testing-library/react 测试基建", () => {
  it("在 jsdom 中渲染组件并驱动用户事件", async () => {
    const user = userEvent.setup();
    render(<Counter />);

    const button = screen.getByRole("button", { name: "count:0" });
    await user.click(button);

    expect(screen.getByRole("button", { name: "count:1" })).toBe(button);
    expect(document.body.textContent).toContain("count:1");
  });

  it("afterEach cleanup 卸载上个用例的 DOM", () => {
    render(<p>上一个用例的残留</p>);
    expect(screen.queryByText("上一个用例的残留")).not.toBeNull();
  });

  it("上个用例的渲染结果已由 setup cleanup 清理", () => {
    expect(screen.queryByText("上一个用例的残留")).toBeNull();
    expect(document.body.textContent).toBe("");
  });
});
