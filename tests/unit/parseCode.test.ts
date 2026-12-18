import { describe, expect, it } from "vitest";
import { computeLineDiffStats, parseCodeBlocks } from "@/lib/parseCode";

describe("parseCodeBlocks", () => {
  it("parses colon-tagged, attribute-tagged, and comment-tagged fences", () => {
    const md = `
Here are your updates:

\`\`\`tsx:src/App.tsx
export default function App() {
  return <div>Hello</div>;
}
\`\`\`

\`\`\`css path="src/index.css"
body { margin: 0; }
\`\`\`

\`\`\`js
// filepath: src/helper.js
export const x = 1;
\`\`\`
`;

    const res = parseCodeBlocks(md);
    expect(res.warnings).toEqual([]);
    expect(res.edits).toHaveLength(3);
    expect(res.edits[0].path).toBe("src/App.tsx");
    expect(res.edits[1].path).toBe("src/index.css");
    expect(res.edits[2].path).toBe("src/helper.js");
    expect(res.edits[2].content).toBe("export const x = 1;");
  });

  it("parses file path from preceding markdown heading and deduplicates", () => {
    const md = `
### \`src/App.jsx\`
\`\`\`jsx
const v = 1;
\`\`\`

### \`src/App.jsx\`
\`\`\`jsx
const v = 2;
\`\`\`
`;
    const res = parseCodeBlocks(md);
    expect(res.edits).toHaveLength(1);
    expect(res.edits[0].content).toBe("const v = 2;");
  });

  it("warns and skips unsafe paths and unclosed fences", () => {
    const md = `
\`\`\`js:../escape.js
bad()
\`\`\`

\`\`\`ts:src/good.ts
unclosed
`;
    const res = parseCodeBlocks(md);
    expect(res.edits).toHaveLength(0);
    expect(res.warnings.length).toBe(2);
  });

  it("computes line diff statistics accurately", () => {
    const stats = computeLineDiffStats("a\nb\nc", "a\nx\ny\nc");
    expect(stats).toEqual({ added: 2, removed: 1 });
  });
});
