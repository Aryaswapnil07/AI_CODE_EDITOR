import { describe, expect, it } from "vitest";
import {
  buildFimContext,
  buildProjectContext,
  extractRelativeImports,
} from "@/lib/context";

describe("context builder", () => {
  it("extracts relative imports from active file", () => {
    const src = `
import Header from "./Header";
import { util } from "../lib/util";
import React from "react";
`;
    expect(extractRelativeImports(src, "src/components/App.tsx")).toEqual([
      "src/components/Header",
      "src/lib/util",
    ]);
  });

  it("prioritizes errors, active file, and related imports within budget", () => {
    const built = buildProjectContext({
      activeFile: "src/App.jsx",
      activeContent: 'import Header from "./Header";\nexport default function App() {}',
      files: [
        { path: "src/App.jsx", content: 'import Header from "./Header";' },
        { path: "src/Header.jsx", content: "export default function Header() { return null; }" },
        { path: "package.json", content: '{"name":"demo"}' },
      ],
      terminalErrors: ["ReferenceError: Header is not defined"],
      maxChars: 5000,
    });

    expect(built.includedFiles).toContain("src/App.jsx");
    expect(built.includedFiles).toContain("src/Header.jsx");
    expect(built.promptContext).toContain("ReferenceError: Header is not defined");
    expect(built.truncated).toBe(false);
  });

  it("truncates oversized files cleanly to budget", () => {
    const built = buildProjectContext({
      activeFile: "src/big.ts",
      activeContent: "x".repeat(5000),
      files: [{ path: "src/big.ts", content: "x".repeat(5000) }],
      maxChars: 2000,
    });

    expect(built.truncated).toBe(true);
    expect(built.totalChars).toBeLessThanOrEqual(2050);
  });

  it("builds bounded FIM prefix and suffix around cursor", () => {
    const text = "line1\nconst x = \nline3";
    const fim = buildFimContext(text, 2, 11);
    expect(fim.prefix).toBe("line1\nconst x = ");
    expect(fim.suffix).toBe("\nline3");
  });
});
