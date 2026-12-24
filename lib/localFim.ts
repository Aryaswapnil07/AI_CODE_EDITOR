/**
 * Fast, deterministic client/server local Fill-in-the-Middle autocomplete engine
 * covering JavaScript, TypeScript, React/Next.js, Python, Java, C/C++, CSS, HTML, and SQL,
 * plus partial-word continuation and in-file symbol extraction.
 */
export interface LocalFimInput {
  prefix: string;
  suffix?: string;
  language?: string;
  filePath?: string;
}

function normalizeLang(language?: string, filePath?: string): string {
  const raw = (language || filePath?.split(".").pop() || "").toLowerCase();
  if (raw === "py") return "python";
  if (raw === "js" || raw === "mjs" || raw === "cjs") return "javascript";
  if (raw === "ts") return "typescript";
  if (raw === "jsx") return "javascriptreact";
  if (raw === "tsx") return "typescriptreact";
  if (raw === "h" || raw === "cc" || raw === "cpp" || raw === "hpp") return "c";
  return raw;
}

function extractDeclaredSymbols(source: string): string[] {
  const symbols = new Set<string>();
  const patterns = [
    /\b(?:const|let|var|function|class)\s+([a-zA-Z_]\w{2,})/g,
    /\bdef\s+([a-zA-Z_]\w{2,})\s*\(/g,
    /\b(?:int|double|float|long|void|String|boolean)\s+([a-zA-Z_]\w{2,})/g,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(source)) !== null) {
      symbols.add(m[1]);
      if (symbols.size >= 30) break;
    }
  }
  return Array.from(symbols);
}

function matchPartialWord(
  word: string,
  candidates: Array<{ trigger: string; completion: string }>
): string {
  if (!word || word.length < 2) return "";
  for (const item of candidates) {
    if (item.trigger.startsWith(word) && item.trigger !== word) {
      return item.trigger.slice(word.length) + item.completion;
    }
  }
  return "";
}

export function completeLocalFim(input: LocalFimInput): string {
  const lang = normalizeLang(input.language, input.filePath);
  const currentLine = input.prefix.split("\n").pop() ?? "";
  const trimmed = currentLine.trimEnd();
  const indentMatch = currentLine.match(/^(\s*)/);
  const indent = indentMatch?.[1] ?? "";
  const hasTrailingSpace = /[ \t]$/.test(currentLine);
  const sp = (text: string) => (hasTrailingSpace ? text : ` ${text}`);
  const partialWordMatch = currentLine.match(/([a-zA-Z_#.][\w.]*)$/);
  const partialWord = partialWordMatch?.[1] ?? "";

  // 1. Starter snippet on empty file
  if (!input.prefix.trim()) {
    if (lang === "python") {
      return `def main() -> None:\n    print("Hello from Python")\n\n\nif __name__ == "__main__":\n    main()`;
    }
    if (lang === "java") {
      return `public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello from Java");\n    }\n}`;
    }
    if (lang === "c") {
      return `#include <stdio.h>\n\nint main(void) {\n    printf("Hello from C\\n");\n    return 0;\n}`;
    }
    if (lang === "javascript") {
      return `function main() {\n  console.log("Hello from JavaScript");\n}\n\nmain();`;
    }
    if (lang === "typescript") {
      return `function main(): void {\n  console.log("Hello from TypeScript");\n}\n\nmain();`;
    }
    if (lang === "html") {
      return `<!doctype html>\n<html lang="en">\n  <body>\n    <h1>Hello World</h1>\n  </body>\n</html>`;
    }
  }

  // 2. Python continuous suggestions
  if (lang === "python") {
    const t = trimmed.trim();
    if (t.startsWith("def ") && !t.includes(":")) {
      return t.includes("(") ? ":\n    pass" : "(value):\n    return value";
    }
    if (t.startsWith("class ") && !t.includes(":")) {
      return ":\n    def __init__(self) -> None:\n        pass";
    }
    if (t.endsWith("print(")) return `f"Result: {value}")`;
    if (t.startsWith("for ") && !t.includes(" in ")) return " in items:\n    print(item)";
    if (t.startsWith("for ") && t.includes("range(") && !t.endsWith(":")) return "):\n    print(i)";
    if (t.startsWith("while ") && !t.endsWith(":")) return ":\n    break";
    if (t.startsWith("if __name__")) return ` == "__main__":\n    main()`;
    if (t.startsWith("elif ") && !t.endsWith(":")) return ":\n    pass";
    if (t.startsWith("if ") && !t.endsWith(":")) return ":\n    pass";
    if (t === "else:") return `\n${indent}    pass`;
    if (t.startsWith("with open(")) {
      return `"data.txt", "r", encoding="utf-8") as f:\n${indent}    content = f.read()`;
    }
    if (t === "try:") return `\n${indent}    pass\n${indent}except Exception as exc:\n${indent}    print(exc)`;
    if (t === "return") return sp("None");
    if (t.startsWith("import ") || t === "import") return sp("json");
    if (t.startsWith("from ") || t === "from") return sp("typing import Any");
    if (t.endsWith(":")) return `\n${indent}    `;

    const pyPartial = matchPartialWord(partialWord, [
      { trigger: "print(", completion: 'f"{value}")' },
      { trigger: "range(", completion: "10)" },
      { trigger: "enumerate(", completion: "items)" },
      { trigger: "return ", completion: "result" },
      { trigger: "import ", completion: "json" },
    ]);
    if (pyPartial) return pyPartial;
  }

  // 3. Java continuous suggestions
  if (lang === "java") {
    const t = trimmed.trim();
    if (t.endsWith("System.out.println(")) return `"Ready");`;
    if (t.endsWith("System.out.print(")) return `"Value: ");`;
    if (t.endsWith("System.out.")) return `println("Ready");`;
    if (t.startsWith("public static void main")) return "(String[] args) {\n        \n    }";
    if (t.startsWith("public static") && !t.includes("{")) return " void run() {\n        \n    }";
    if (t.startsWith("public class ") && !t.includes("{")) {
      return " {\n    public static void main(String[] args) {\n        \n    }\n}";
    }
    if (t.startsWith("for (") && !t.includes(")")) return "int i = 0; i < items.size(); i++) {\n            \n        }";
    if (t.startsWith("if (") && !t.includes(")")) return "condition) {\n            \n        }";
    if (t === "try {") return `\n${indent}    \n${indent}} catch (Exception e) {\n${indent}    e.printStackTrace();\n${indent}}`;
    if (t.startsWith("import java.")) return "util.List;";

    const javaPartial = matchPartialWord(partialWord, [
      { trigger: "System.out.println(", completion: '"Ready");' },
      { trigger: "public static void main(", completion: "String[] args) {\n    \n}" },
      { trigger: "ArrayList<>", completion: "()" },
    ]);
    if (javaPartial) return javaPartial;
  }

  // 4. C / C++ continuous suggestions
  if (lang === "c") {
    const t = trimmed.trim();
    if (t === "#include") return sp("<stdio.h>");
    if (t.startsWith("#include <") && !t.includes(">")) return "stdio.h>";
    if (t.endsWith("printf(")) return `"%d\\n", count);`;
    if (t.endsWith("scanf(")) return `"%d", &value);`;
    if (t.endsWith("std::cout <<")) return sp(`"Ready" << std::endl;`);
    if (t.startsWith("int main(") && !t.includes(")")) return "void) {\n    \n    return 0;\n}";
    if (t.startsWith("for (") && !t.includes(")")) return "int i = 0; i < n; i++) {\n        \n    }";
    if (t.startsWith("while (") && !t.includes(")")) return "i < n) {\n        i++;\n    }";
    if (t.startsWith("if (") && !t.includes(")")) return "ptr == NULL) {\n        return 1;\n    }";
    if (t.startsWith("typedef struct") && !t.includes("{")) return " {\n    int value;\n} Node;";
    if (t === "return") return sp("0;");

    const cPartial = matchPartialWord(partialWord, [
      { trigger: "#include <stdio.h>", completion: "" },
      { trigger: "printf(", completion: '"%d\\n", value);' },
      { trigger: "malloc(", completion: "sizeof(int) * count)" },
    ]);
    if (cPartial) return cPartial;
  }

  // 5. CSS / SCSS
  if (lang === "css" || lang === "scss") {
    const t = trimmed.trim();
    if (t.endsWith("display:")) return " flex;";
    if (t.endsWith("justify-content:")) return " center;";
    if (t.endsWith("align-items:")) return " center;";
    if (t.endsWith("border-radius:")) return " 0.5rem;";
    if (t.endsWith("transition:")) return " all 150ms ease;";
    if (t.startsWith("@media") && !t.includes("{")) return " (min-width: 768px) {\n  \n}";
  }

  // 6. HTML / XML
  if (lang === "html" || lang === "xml") {
    const t = trimmed.trim();
    if (t.endsWith("<button")) return ` type="button">Click</button>`;
    if (t.endsWith("<div")) return ` class="container"></div>`;
    if (t.endsWith("<input")) return ` type="text" placeholder="Enter value" />`;
  }

  // 7. SQL
  if (lang === "sql") {
    const t = trimmed.trim().toUpperCase();
    if (t.startsWith("SELECT")) return " * FROM users WHERE id = 1;";
    if (t.startsWith("CREATE TABLE")) {
      return " items (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL\n);";
    }
  }

  // 8. JavaScript / TypeScript / React / Next.js
  const t = trimmed.trim();
  if (/useState\s*\($/.test(t)) return `false)`;
  if (/const\s+\[\w+,\s*set\w+\]\s*=\s*$/.test(t)) return `useState("")`;
  if (/useEffect\s*\(\s*$/.test(t)) return `() => {\n${indent}  \n${indent}}, [])`;
  if (/console\.log\s*\($/.test(t)) return `"debug:", value)`;
  if (/\.map\s*\($/.test(t)) return `(item) => (\n${indent}  <div key={item.id}>{item.name}</div>\n${indent}))`;
  if (/\.filter\s*\($/.test(t)) return `(item) => Boolean(item))`;
  if (/onClick=\{?$/.test(t)) return t.endsWith("{") ? `() => {}}` : `{() => {}}`;
  if (/className="?$/.test(t)) return t.endsWith('"') ? `card"` : `"card"`;
  if (t.endsWith("console.")) return `log("ready");`;
  if (t.endsWith("=>")) return ` {\n${indent}  \n${indent}}`;
  if (t === "const" || t.endsWith(" const")) return sp("item = ");
  if (t === "let" || t.endsWith(" let")) return sp("value = ");
  if (t === "return") return sp("null;");
  if (t === "await" || t.endsWith(" await")) return sp(`fetch("/api/health");`);
  if (t === "export default") return sp(`function Page() {\n  return <main />;\n}`);
  if (t.endsWith("function")) return sp("handleAction() {\n  \n}");
  if (t.endsWith("async function")) return sp("runTask() {\n  \n}");
  if (t.endsWith("return (")) return `\n${indent}  <section className="card">\n${indent}    \n${indent}  </section>\n${indent}`;
  if (t === "import") return sp(`{ useState } from "react";`);
  if (t.endsWith("fetch(")) return `"/api/health")`;

  const jsPartial = matchPartialWord(partialWord, [
    { trigger: "console.log(", completion: '"ready");' },
    { trigger: "useState(", completion: "0)" },
    { trigger: "useEffect(", completion: "() => {\n  \n}, [])" },
    { trigger: "export default function ", completion: "Component() {\n  return <div />;\n}" },
    { trigger: "function ", completion: "handleAction() {\n  \n}" },
    { trigger: "return ", completion: "null;" },
  ]);
  if (jsPartial) return jsPartial;

  // 9. In-file declared symbol completion (works across all languages!)
  if (partialWord.length >= 2 && /^[a-zA-Z_]\w+$/.test(partialWord)) {
    const symbols = extractDeclaredSymbols(input.prefix);
    const match = symbols.find(
      (sym) => sym.startsWith(partialWord) && sym !== partialWord
    );
    if (match) {
      return match.slice(partialWord.length);
    }
  }

  return "";
}
