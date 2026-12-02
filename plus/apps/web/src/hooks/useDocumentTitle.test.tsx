import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useDocumentTitle } from "./useDocumentTitle.js";

function Harness({ title }: { readonly title: string }) {
  useDocumentTitle(title);
  return null;
}

describe("useDocumentTitle", () => {
  it("sets a descriptive SPA tab title", () => {
    render(<Harness title="活动工作台 · ArtFlow" />);
    expect(document.title).toBe("活动工作台 · ArtFlow");
  });
});
