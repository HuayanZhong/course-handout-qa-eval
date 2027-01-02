import { describe, expect, it } from "vitest";

import { decodeXmlEntities } from "../src/main/parse/xml-entities.ts";

describe("xml entity decoding", () => {
  it("decodes named, hex and decimal entities", () => {
    expect(decodeXmlEntities("A &amp; B &lt;C&gt; &#x1F600; &#20013;")).toBe("A & B <C> 😀 中");
  });

  it("keeps malformed entities literal and rejects surrogate code points", () => {
    expect(decodeXmlEntities("&#12a; &#xD800; &#999999999; &unknown;")).toBe(
      "&#12a; &#xD800; &#999999999; &unknown;",
    );
  });
});
