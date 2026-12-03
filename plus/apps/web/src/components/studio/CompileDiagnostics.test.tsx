import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CompileDiagnostics, compileIssues } from "./CompileDiagnostics.js";

const issues = [
  { code: "MISSING_QUESTION", message: "Question missing", path: "questionnaire.questions.0" },
  { code: "MISSING_QUESTION", message: "Another missing question", path: "questionnaire.questions.0" },
  { code: "MAX_BYTES_TOO_LARGE", message: "Too large", path: "materials.maxBytes" },
];

describe("CompileDiagnostics", () => {
  it("renders the issue count, distribution chart and message list", () => {
    render(<CompileDiagnostics issues={issues} />);

    expect(screen.getByText("编译问题")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "编译问题分布" })).toBeInTheDocument();
    expect(screen.getByText("问卷")).toBeInTheDocument();
    expect(screen.getByText("材料")).toBeInTheDocument();
    expect(screen.getAllByText("MISSING_QUESTION").length).toBeGreaterThan(0);
    expect(screen.getByText("Too large")).toBeInTheDocument();
  });

  it("only accepts well-formed compile issue details", () => {
    expect(compileIssues(issues)).toHaveLength(3);
    expect(compileIssues([])).toEqual([]);
    expect(compileIssues("not an array")).toBeNull();
    expect(compileIssues([{ code: "MISSING_PATH" }])).toBeNull();
    expect(compileIssues([...issues, { code: "MISSING_PATH" }])).toBeNull();
  });
});
