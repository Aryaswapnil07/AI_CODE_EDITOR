"use client";

import React, { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { configureMonacoLoader } from "@/lib/monacoConfig";

configureMonacoLoader();
import { Check, CheckCheck, Columns2, Rows2, X, XCircle } from "lucide-react";
import { detectLanguage } from "@/lib/fileTree";
import { computeLineDiffStats } from "@/lib/parseCode";
import { useEditor, useEditorDispatch } from "@/state/EditorContext";
import { useTheme } from "@/state/ThemeContext";

const MonacoDiffEditor = dynamic(
  () => import("@monaco-editor/react").then((m) => m.DiffEditor),
  { ssr: false }
);

interface DiffPanelProps {
  onAcceptDiff: (diffId: string) => void;
  onRejectDiff: (diffId: string) => void;
  onAcceptAll: () => void;
  onRejectAll: () => void;
}

export const DiffPanel = React.memo(function DiffPanel({
  onAcceptDiff,
  onRejectDiff,
  onAcceptAll,
  onRejectAll,
}: DiffPanelProps) {
  const { pendingDiffs, activeDiffId } = useEditor();
  const dispatch = useEditorDispatch();
  const { theme } = useTheme();
  const [inlineMode, setInlineMode] = useState(false);

  const activeDiff =
    pendingDiffs.find((d) => d.id === activeDiffId) ?? pendingDiffs[0] ?? null;

  const stats = useMemo(() => {
    if (!activeDiff) return { added: 0, removed: 0 };
    return computeLineDiffStats(
      activeDiff.originalContent,
      activeDiff.newContent
    );
  }, [activeDiff]);

  if (!activeDiff) return null;

  return (
    <div className="flex h-full flex-col bg-background">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3 py-2">
        <div className="flex items-center gap-2 overflow-x-auto">
          <span className="rounded bg-[var(--accent-orange-soft)] px-2 py-0.5 text-xs font-medium text-[var(--accent-orange-ink)]">
            Diff Review ({pendingDiffs.length})
          </span>
          {pendingDiffs.map((diff) => {
            const isSelected = diff.id === activeDiff.id;
            return (
              <button
                key={diff.id}
                type="button"
                onClick={() => dispatch({ type: "selectDiff", id: diff.id })}
                className={`flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-xs transition-colors ${
                  isSelected
                    ? "border-[var(--accent-orange)] bg-secondary text-foreground"
                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>{diff.path}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="mr-1 font-mono text-xs tabular-nums">
            <span className="text-[var(--accent-orange-ink)]">+{stats.added}</span>{" "}
            <span className="text-destructive">-{stats.removed}</span>
          </span>

          <button
            type="button"
            title={inlineMode ? "Switch to side-by-side diff" : "Switch to unified inline diff"}
            onClick={() => setInlineMode((v) => !v)}
            className="flex items-center gap-1 rounded-md border border-border bg-secondary px-2 py-1 text-xs text-foreground transition-colors hover:border-[var(--accent-orange)]"
          >
            {inlineMode ? (
              <Columns2 className="size-3.5" />
            ) : (
              <Rows2 className="size-3.5" />
            )}
            <span>{inlineMode ? "Split" : "Inline"}</span>
          </button>

          <button
            type="button"
            onClick={() => onRejectDiff(activeDiff.id)}
            className="flex items-center gap-1 rounded-md border border-destructive/35 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/20"
          >
            <X className="size-3.5" />
            Reject
          </button>

          <button
            type="button"
            onClick={() => onAcceptDiff(activeDiff.id)}
            className="flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground hover:opacity-90"
          >
            <Check className="size-3.5" />
            Accept
          </button>

          {pendingDiffs.length > 1 && (
            <>
              <button
                type="button"
                onClick={onRejectAll}
                className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:text-destructive"
              >
                <XCircle className="size-3.5" />
                Reject All
              </button>
              <button
                type="button"
                onClick={onAcceptAll}
                className="flex items-center gap-1 rounded-md border border-[var(--accent-orange)]/50 bg-[var(--accent-orange-soft)] px-2 py-1 text-xs font-medium text-[var(--accent-orange-ink)] hover:opacity-90"
              >
                <CheckCheck className="size-3.5" />
                Accept All
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0">
        <MonacoDiffEditor
          key={`${activeDiff.id}-${inlineMode}`}
          height="100%"
          theme={theme === "dark" ? "vs-dark" : "vs"}
          language={detectLanguage(activeDiff.path)}
          original={activeDiff.originalContent}
          modified={activeDiff.newContent}
          options={{
            readOnly: true,
            renderSideBySide: !inlineMode,
            minimap: { enabled: false },
            fontSize: 13,
            fontFamily: "var(--font-geist-mono), monospace",
            scrollBeyondLastLine: false,
            automaticLayout: true,
          }}
        />
      </div>
    </div>
  );
});
