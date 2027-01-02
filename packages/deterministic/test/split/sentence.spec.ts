import { describe, expect, it } from "vitest";

import { segmentSentenceRanges } from "../../src/split/sentence.ts";
import { codePoints } from "../../src/text/code-point.ts";

function sentenceTexts(text: string): string[] {
  const points = codePoints(text);
  return segmentSentenceRanges(text).map((range) => points.slice(range.start, range.end).join(""));
}

describe("sentence-v1 句界规则", () => {
  it("中文句末标点均可成界", () => {
    expect(sentenceTexts("第一句。第二句！第三句？第四句…")).toEqual([
      "第一句。",
      "第二句！",
      "第三句？",
      "第四句…",
    ]);
    expect(sentenceTexts("你好。世界")).toEqual(["你好。", "世界"]);
  });

  it("英文终止符需后续空白或段尾", () => {
    expect(sentenceTexts("Hello world. How are you? Fine!")).toEqual([
      "Hello world.",
      "How are you?",
      "Fine!",
    ]);
    // 无空格连写不切（已文档化取舍）
    expect(sentenceTexts("Hi.There")).toEqual(["Hi.There"]);
  });

  it("小数点 / 版本号不误切", () => {
    expect(sentenceTexts("圆周率是 3.14。")).toEqual(["圆周率是 3.14。"]);
    expect(sentenceTexts("Pi is 3.14 and e is 2.71.")).toEqual(["Pi is 3.14 and e is 2.71."]);
    expect(sentenceTexts("v1.2 发布。")).toEqual(["v1.2 发布。"]);
  });

  it("闭合引号 / 括号紧随句末标点归属前句", () => {
    expect(sentenceTexts("他说：“你好。”然后走了。")).toEqual(["他说：“你好。”", "然后走了。"]);
    expect(sentenceTexts("“Hello.” Next.")).toEqual(["“Hello.”", "Next."]);
    expect(sentenceTexts("（这是注释。）下一句。")).toEqual(["（这是注释。）", "下一句。"]);
  });

  it("省略号与连续终止符合并", () => {
    expect(sentenceTexts("等等……然后呢？")).toEqual(["等等……", "然后呢？"]);
    expect(sentenceTexts("Wait... what?")).toEqual(["Wait...", "what?"]);
    expect(sentenceTexts("真的吗？！好吧。")).toEqual(["真的吗？！", "好吧。"]);
  });

  it("内置缩写与单个大写字母后不切；etc. 不切", () => {
    expect(sentenceTexts("Mr. Smith came. He left.")).toEqual(["Mr. Smith came.", "He left."]);
    expect(sentenceTexts("Use e.g. this. Done.")).toEqual(["Use e.g. this.", "Done."]);
    expect(sentenceTexts("See Fig. 3 now.")).toEqual(["See Fig. 3 now."]);
    expect(sentenceTexts("Cats, dogs, etc. are here. Next.")).toEqual([
      "Cats, dogs, etc. are here.",
      "Next.",
    ]);
    expect(sentenceTexts("Section A. Next")).toEqual(["Section A. Next"]);
  });

  it("分号 / 冒号 / 逗号 / 顿号不作句界", () => {
    expect(sentenceTexts("一，二；三：四、五。")).toEqual(["一，二；三：四、五。"]);
  });

  it("段首 / 段尾空白不属于句段可见区间，空白段返回空", () => {
    expect(sentenceTexts("  \t你好。  ")).toEqual(["你好。"]);
    expect(segmentSentenceRanges("　　")).toEqual([]);
    expect(segmentSentenceRanges("   ")).toEqual([]);
  });
});
