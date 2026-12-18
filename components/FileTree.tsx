"use client";

import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileJson,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { buildFileTree, detectLanguage, type FileTreeNode } from "@/lib/fileTree";
import { normalizeProjectPath } from "@/lib/pathGuard";
import { useEditor, useEditorDispatch } from "@/state/EditorContext";
import { HintTooltip } from "./HintTooltip";

interface FileTreeProps {
  onCreateFile: (path: string) => void;
  onCreateFolder: (path: string) => void;
  onRenamePath: (oldPath: string, newPath: string, isFolder: boolean) => void;
  onDeletePath: (path: string, isFolder: boolean) => void;
}

function getFileIconColor(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".tsx") || lower.endsWith(".ts")) return "text-[var(--accent-orange-ink)]";
  if (lower.endsWith(".jsx") || lower.endsWith(".js")) return "text-[var(--accent-orange)]";
  if (lower.endsWith(".py")) return "text-[var(--accent-orange-ink)]";
  if (lower.endsWith(".java")) return "text-[var(--accent-orange)]";
  if (lower.endsWith(".c") || lower.endsWith(".h") || lower.endsWith(".cpp")) return "text-foreground";
  if (lower.endsWith(".css") || lower.endsWith(".scss")) return "text-foreground";
  if (lower.endsWith(".json")) return "text-muted-foreground";
  if (lower.endsWith(".html")) return "text-[var(--accent-orange)]";
  if (lower.endsWith(".md")) return "text-foreground/85";
  return "text-muted-foreground";
}

function FileIcon({ name }: { name: string }) {
  const lower = name.toLowerCase();
  const color = getFileIconColor(name);
  if (lower.endsWith(".json")) {
    return <FileJson className={`size-3.5 shrink-0 ${color}`} />;
  }
  if (lower.endsWith(".md") || lower.endsWith(".txt")) {
    return <FileText className={`size-3.5 shrink-0 ${color}`} />;
  }
  return <FileCode2 className={`size-3.5 shrink-0 ${color}`} />;
}

export const FileTree = React.memo(function FileTree({
  onCreateFile,
  onCreateFolder,
  onRenamePath,
  onDeletePath,
}: FileTreeProps) {
  const { filePaths, emptyFolders, activeFile, dirty, pendingDiffs } = useEditor();
  const dispatch = useEditorDispatch();

  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    src: true,
    "src/components": true,
  });
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState<{
    type: "file" | "folder";
    parentPath: string;
  } | null>(null);
  const [draftName, setDraftName] = useState("");
  const [renamingPath, setRenamingPath] = useState<{
    path: string;
    isFolder: boolean;
  } | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const pendingDiffPaths = useMemo(
    () => new Set(pendingDiffs.map((d) => d.path)),
    [pendingDiffs]
  );

  const filteredPaths = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return filePaths;
    return filePaths.filter((p) => p.toLowerCase().includes(q));
  }, [filePaths, filter]);

  const tree = useMemo(
    () => buildFileTree(filteredPaths, filter.trim() ? [] : emptyFolders),
    [filteredPaths, emptyFolders, filter]
  );

  const toggleFolder = (path: string) => {
    setExpanded((prev) => ({ ...prev, [path]: !(prev[path] ?? false) }));
  };

  const commitCreate = () => {
    if (!creating) return;
    const raw = normalizeProjectPath(draftName);
    if (raw) {
      const full = creating.parentPath ? `${creating.parentPath}/${raw}` : raw;
      if (creating.type === "file") {
        onCreateFile(full);
      } else {
        onCreateFolder(full);
        setExpanded((prev) => ({ ...prev, [full]: true }));
      }
      if (creating.parentPath) {
        setExpanded((prev) => ({ ...prev, [creating.parentPath]: true }));
      }
    }
    setCreating(null);
    setDraftName("");
  };

  const commitRename = () => {
    if (!renamingPath) return;
    const trimmed = renameDraft.trim();
    if (trimmed) {
      const parts = renamingPath.path.split("/");
      parts.pop();
      const nextPath = parts.length > 0 ? `${parts.join("/")}/${trimmed}` : trimmed;
      if (nextPath !== renamingPath.path) {
        onRenamePath(renamingPath.path, nextPath, renamingPath.isFolder);
      }
    }
    setRenamingPath(null);
    setRenameDraft("");
  };

  const renderNode = (node: FileTreeNode, depth: number) => {
    const isFolder = node.type === "folder";
    const isOpen = filter.trim() ? true : (expanded[node.path] ?? depth < 1);
    const isActive = !isFolder && activeFile === node.path;
    const isDirty = !isFolder && Boolean(dirty[node.path]);
    const hasPendingDiff = !isFolder && pendingDiffPaths.has(node.path);
    const isRenaming = renamingPath?.path === node.path;

    return (
      <div key={node.path}>
        <div
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
          className={`group flex h-7 items-center gap-1.5 border-l-2 pr-2 text-xs transition-all duration-150 select-none cursor-pointer ${
            isActive
              ? "border-l-[var(--accent-orange)] bg-secondary text-foreground font-medium"
              : "border-l-transparent text-muted-foreground hover:border-l-[var(--accent-orange)]/65 hover:bg-secondary/65 hover:text-foreground"
          }`}
          onClick={() => {
            if (isRenaming) return;
            if (isFolder) {
              toggleFolder(node.path);
            } else {
              dispatch({ type: "open", path: node.path });
            }
          }}
        >
          {isFolder ? (
            <>
              {isOpen ? (
                <ChevronDown className="size-3.5 shrink-0 text-[var(--ink-muted)] transition-colors group-hover:text-foreground" />
              ) : (
                <ChevronRight className="size-3.5 shrink-0 text-[var(--ink-muted)] transition-colors group-hover:text-foreground" />
              )}
              {isOpen ? (
                <FolderOpen className="size-3.5 shrink-0 text-[var(--accent-orange-ink)] transition-transform duration-150 group-hover:scale-105" />
              ) : (
                <Folder className="size-3.5 shrink-0 text-[var(--accent-orange)] transition-transform duration-150 group-hover:scale-105" />
              )}
            </>
          ) : (
            <>
              <span className="w-3.5 shrink-0" />
              <FileIcon name={node.name} />
            </>
          )}

          {isRenaming ? (
            <input
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") {
                  setRenamingPath(null);
                  setRenameDraft("");
                }
              }}
              onBlur={commitRename}
              className="h-5 flex-1 min-w-0 rounded border border-[var(--accent-orange)] bg-background px-1.5 text-xs text-foreground outline-none"
            />
          ) : (
            <HintTooltip
              side="right"
              label={node.path}
              shortcut={
                isFolder ? "Folder" : detectLanguage(node.path).toUpperCase()
              }
            >
              <span className="flex-1 truncate font-mono text-[12px] transition-transform duration-150 group-hover:translate-x-0.5">
                {node.name}
              </span>
            </HintTooltip>
          )}

          <div className="flex items-center gap-1">
            {hasPendingDiff && (
              <HintTooltip label="Pending AI diff" side="right">
                <span className="rounded bg-[var(--accent-orange-soft)] px-1 text-[10px] font-semibold text-[var(--accent-orange-ink)]">
                  M
                </span>
              </HintTooltip>
            )}
            {isDirty && (
              <HintTooltip label="Unsaved changes" side="right">
                <span className="size-1.5 rounded-full bg-[var(--accent-orange)]" />
              </HintTooltip>
            )}
            {!isRenaming && (
              <div className="hidden items-center gap-0.5 group-hover:flex">
                {isFolder && (
                  <HintTooltip label="New file inside folder">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpanded((prev) => ({ ...prev, [node.path]: true }));
                        setCreating({ type: "file", parentPath: node.path });
                        setDraftName("");
                      }}
                      className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    >
                      <FilePlus2 className="size-3" />
                    </button>
                  </HintTooltip>
                )}
                <HintTooltip label="Rename">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRenamingPath({ path: node.path, isFolder });
                      setRenameDraft(node.name);
                    }}
                    className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                  >
                    <Pencil className="size-3" />
                  </button>
                </HintTooltip>
                <HintTooltip label="Delete">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeletePath(node.path, isFolder);
                    }}
                    className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-destructive/20 hover:text-destructive"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </HintTooltip>
              </div>
            )}
          </div>
        </div>

        {isFolder && isOpen && (
          <div>
            {creating && creating.parentPath === node.path && (
              <div
                style={{ paddingLeft: `${(depth + 1) * 12 + 24}px` }}
                className="flex h-7 items-center pr-2"
              >
                <input
                  autoFocus
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder={
                    creating.type === "file" ? "Component.jsx" : "folder-name"
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitCreate();
                    if (e.key === "Escape") {
                      setCreating(null);
                      setDraftName("");
                    }
                  }}
                  onBlur={commitCreate}
                  className="h-5 w-full rounded border border-[var(--accent-orange)] bg-background px-1.5 font-mono text-xs text-foreground outline-none"
                />
              </div>
            )}
            {node.children?.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="flex h-full flex-col bg-card text-foreground">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-3">
        <span className="text-xs font-medium text-foreground">Explorer</span>
        <div className="flex items-center gap-1">
          <HintTooltip label="Create new file">
            <button
              type="button"
              aria-label="New File"
              onClick={() => {
                setCreating({ type: "file", parentPath: "" });
                setDraftName("");
              }}
              className="rounded p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <FilePlus2 className="size-3.5" />
            </button>
          </HintTooltip>
          <HintTooltip label="Create new folder">
            <button
              type="button"
              aria-label="New Folder"
              onClick={() => {
                setCreating({ type: "folder", parentPath: "" });
                setDraftName("");
              }}
              className="rounded p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <FolderPlus className="size-3.5" />
            </button>
          </HintTooltip>
        </div>
      </div>

      <div className="border-b border-border/80 p-2">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter files..."
            className="h-7 w-full rounded-md border border-border bg-background pr-6 pl-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
          />
          {filter && (
            <button
              type="button"
              onClick={() => setFilter("")}
              className="absolute right-1.5 text-[var(--ink-muted)] hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-1">
        {creating && creating.parentPath === "" && (
          <div className="flex h-7 items-center px-3">
            <input
              autoFocus
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder={
                creating.type === "file" ? "src/NewFile.jsx" : "src/utils"
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") commitCreate();
                if (e.key === "Escape") {
                  setCreating(null);
                  setDraftName("");
                }
              }}
              onBlur={commitCreate}
              className="h-5 w-full rounded border border-[var(--accent-orange)] bg-background px-1.5 font-mono text-xs text-foreground outline-none"
            />
          </div>
        )}

        {tree.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-[var(--ink-muted)]">
            {filter ? "No matching files." : "No files in this project yet."}
          </div>
        ) : (
          tree.map((node) => renderNode(node, 0))
        )}
      </div>
    </aside>
  );
});
