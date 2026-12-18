import { describe, expect, it } from "vitest";
import {
  buildFileTree,
  detectLanguage,
  filesToWebContainerTree,
  getAncestorFolders,
} from "@/lib/fileTree";
import {
  getTemplateById,
  isSupportedTemplateId,
  PROJECT_TEMPLATES,
} from "@/lib/templates";

describe("fileTree", () => {
  it("detects Monaco languages from filenames and extensions", () => {
    expect(detectLanguage("src/App.tsx")).toBe("typescript");
    expect(detectLanguage("src/main.jsx")).toBe("javascript");
    expect(detectLanguage("main.js")).toBe("javascript");
    expect(detectLanguage("main.py")).toBe("python");
    expect(detectLanguage("Main.java")).toBe("java");
    expect(detectLanguage("main.c")).toBe("c");
    expect(detectLanguage("utils.h")).toBe("c");
    expect(detectLanguage("styles/app.css")).toBe("css");
    expect(detectLanguage("package.json")).toBe("json");
    expect(detectLanguage(".env.local")).toBe("ini");
    expect(detectLanguage("Dockerfile")).toBe("dockerfile");
  });

  it("includes javascript, python, java, and c starter templates", () => {
    for (const id of [
      "react-vite",
      "typescript-vite",
      "node-http",
      "javascript",
      "python",
      "java",
      "c",
    ]) {
      expect(isSupportedTemplateId(id)).toBe(true);
      const tpl = getTemplateById(id);
      expect(tpl.id).toBe(id);
      expect(tpl.files.some((f) => f.path === tpl.entryFile)).toBe(true);
    }
    expect(isSupportedTemplateId("unknown-lang")).toBe(false);
    expect(PROJECT_TEMPLATES.length).toBeGreaterThanOrEqual(7);
  });

  it("builds nested sorted tree with folders before files", () => {
    const tree = buildFileTree(
      ["src/main.jsx", "src/components/Button.jsx", "package.json", "README.md"],
      ["src/empty-dir"]
    );

    expect(tree.map((n) => n.name)).toEqual([
      "src",
      "package.json",
      "README.md",
    ]);
    const srcNode = tree[0];
    expect(srcNode.type).toBe("folder");
    expect(srcNode.children?.map((n) => n.name)).toEqual([
      "components",
      "empty-dir",
      "main.jsx",
    ]);
  });

  it("converts flat files to WebContainer FileSystemTree skipping node_modules", () => {
    const wcTree = filesToWebContainerTree([
      { path: "package.json", content: "{}" },
      { path: "src/App.jsx", content: "export default function App() {}" },
      { path: "node_modules/pkg/index.js", content: "ignored" },
    ]);

    expect("package.json" in wcTree).toBe(true);
    expect("src" in wcTree).toBe(true);
    expect("node_modules" in wcTree).toBe(false);
  });

  it("returns ancestor folders", () => {
    expect(getAncestorFolders("src/components/ui/Button.tsx")).toEqual([
      "src",
      "src/components",
      "src/components/ui",
    ]);
  });
});
