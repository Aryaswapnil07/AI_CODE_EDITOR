import type { FileSystemTree } from "@webcontainer/api";
import { normalizeProjectPath, shouldSkipSnapshotPath } from "./pathGuard";

export interface FileTreeNode {
  name: string;
  path: string;
  type: "file" | "folder";
  language?: string;
  children?: FileTreeNode[];
}

export interface ProjectFileRecord {
  path: string;
  content: string;
}

const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "typescript",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  json: "json",
  css: "css",
  scss: "scss",
  html: "html",
  htm: "html",
  md: "markdown",
  mdx: "markdown",
  yml: "yaml",
  yaml: "yaml",
  prisma: "prisma",
  sql: "sql",
  sh: "shell",
  bash: "shell",
  py: "python",
  java: "java",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  hpp: "cpp",
  svg: "xml",
  xml: "xml",
  env: "ini",
  txt: "plaintext",
};

/**
 * Infers a Monaco language identifier from a file path or filename.
 */
export function detectLanguage(filePath: string): string {
  const normalized = normalizeProjectPath(filePath).toLowerCase();
  const base = normalized.split("/").pop() ?? normalized;

  if (base === "dockerfile") return "dockerfile";
  if (base.startsWith(".env")) return "ini";
  if (base === ".gitignore" || base === ".npmrc") return "ini";

  const dotIdx = base.lastIndexOf(".");
  if (dotIdx === -1 || dotIdx === base.length - 1) return "plaintext";
  const ext = base.slice(dotIdx + 1);
  return EXTENSION_LANGUAGE_MAP[ext] ?? "plaintext";
}

/**
 * Converts a flat list of project file paths (and optional empty folder markers
 * ending with `/`) into a sorted hierarchical FileTreeNode array.
 */
export function buildFileTree(
  paths: string[],
  emptyFolders: string[] = []
): FileTreeNode[] {
  interface MutableFolder {
    name: string;
    path: string;
    folders: Map<string, MutableFolder>;
    files: Map<string, FileTreeNode>;
  }

  const root: MutableFolder = {
    name: "",
    path: "",
    folders: new Map(),
    files: new Map(),
  };

  const ensureFolder = (parts: string[]): MutableFolder => {
    let curr = root;
    let accum = "";
    for (const part of parts) {
      accum = accum ? `${accum}/${part}` : part;
      let next = curr.folders.get(part);
      if (!next) {
        next = {
          name: part,
          path: accum,
          folders: new Map(),
          files: new Map(),
        };
        curr.folders.set(part, next);
      }
      curr = next;
    }
    return curr;
  };

  for (const rawFolder of emptyFolders) {
    const clean = normalizeProjectPath(rawFolder);
    if (!clean) continue;
    ensureFolder(clean.split("/"));
  }

  for (const rawPath of paths) {
    const clean = normalizeProjectPath(rawPath);
    if (!clean) continue;
    const segments = clean.split("/");
    const fileName = segments.pop()!;
    const parent = ensureFolder(segments);

    if (!parent.files.has(fileName)) {
      parent.files.set(fileName, {
        name: fileName,
        path: clean,
        type: "file",
        language: detectLanguage(clean),
      });
    }
  }

  const finalize = (folder: MutableFolder): FileTreeNode[] => {
    const childFolders: FileTreeNode[] = Array.from(folder.folders.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((sub) => ({
        name: sub.name,
        path: sub.path,
        type: "folder" as const,
        children: finalize(sub),
      }));

    const childFiles: FileTreeNode[] = Array.from(folder.files.values()).sort(
      (a, b) => a.name.localeCompare(b.name)
    );

    return [...childFolders, ...childFiles];
  };

  return finalize(root);
}

/**
 * Converts a flat array of { path, content } records into a WebContainer FileSystemTree.
 */
export function filesToWebContainerTree(
  files: ProjectFileRecord[]
): FileSystemTree {
  const tree: FileSystemTree = {};

  for (const file of files) {
    const clean = normalizeProjectPath(file.path);
    if (!clean || shouldSkipSnapshotPath(clean)) continue;

    const segments = clean.split("/");
    const fileName = segments.pop()!;

    let cursor: FileSystemTree = tree;
    for (const dir of segments) {
      const existing = cursor[dir];
      if (!existing || !("directory" in existing)) {
        cursor[dir] = { directory: {} };
      }
      cursor = (cursor[dir] as { directory: FileSystemTree }).directory;
    }

    cursor[fileName] = {
      file: {
        contents: file.content,
      },
    };
  }

  return tree;
}

/**
 * Returns all ancestor folder paths for a given file path (e.g. "src/components/Button.tsx" -> ["src", "src/components"]).
 */
export function getAncestorFolders(filePath: string): string[] {
  const clean = normalizeProjectPath(filePath);
  const parts = clean.split("/");
  parts.pop();
  const ancestors: string[] = [];
  let accum = "";
  for (const part of parts) {
    accum = accum ? `${accum}/${part}` : part;
    ancestors.push(accum);
  }
  return ancestors;
}
