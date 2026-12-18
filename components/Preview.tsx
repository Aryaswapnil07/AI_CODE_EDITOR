"use client";

import React, { useMemo, useState } from "react";
import {
  ExternalLink,
  Eye,
  Globe,
  Loader2,
  Monitor,
  Play,
  RefreshCw,
  Smartphone,
  Tablet,
} from "lucide-react";
import type { ProjectFileRecord } from "@/lib/fileTree";
import { buildInstantPreviewHtml } from "@/lib/previewFallback";
import { useRun } from "@/state/RunContext";
import { HintTooltip } from "./HintTooltip";

interface PreviewProps {
  onRunProject: () => void;
  getAllFiles: () => ProjectFileRecord[];
  template?: string;
  previewRevision?: number;
}

const LIVE_WEB_TEMPLATES = new Set([
  "react-vite",
  "typescript-vite",
  "nextjs",
  "javascript",
  "node-http",
]);

type ViewportPreset = "desktop" | "tablet" | "mobile";

export const Preview = React.memo(function Preview({
  onRunProject,
  getAllFiles,
  template,
  previewRevision = 0,
}: PreviewProps) {
  const { status, previewUrl, previewPort, errorMessage } = useRun();
  const [reloadNonce, setReloadNonce] = useState(0);
  const [viewport, setViewport] = useState<ViewportPreset>("desktop");
  const [instantFallback, setInstantFallback] = useState(() =>
    template ? LIVE_WEB_TEMPLATES.has(template) : false
  );

  const frameWidth =
    viewport === "mobile" ? "390px" : viewport === "tablet" ? "768px" : "100%";

  const instantSrcDoc = useMemo(() => {
    if (!instantFallback || previewUrl) return "";
    return buildInstantPreviewHtml(getAllFiles());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instantFallback, reloadNonce, previewUrl, previewRevision]);

  const showInstant = instantFallback && !previewUrl;

  return (
    <div className="flex h-full flex-col bg-[var(--surface-void)] text-foreground">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <Globe
            className={`size-3.5 shrink-0 ${
              previewUrl
                ? "text-[var(--accent-orange)]"
                : showInstant
                  ? "text-[var(--accent-orange-ink)]"
                  : "text-muted-foreground"
            }`}
          />
          <div className="flex h-5 flex-1 items-center truncate rounded border border-border bg-background px-2 font-mono text-[11px] text-muted-foreground">
            {previewUrl ? (
              <span className="truncate">
                {previewUrl} {previewPort ? `(port ${previewPort})` : ""}
              </span>
            ) : showInstant ? (
              <span>Instant Static Preview</span>
            ) : (
              <span>Preview offline</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1">
          {!previewUrl && (
            <HintTooltip
              label="Toggle live stack preview (React, Next.js, HTML/JS)"
              side="top"
            >
              <button
                type="button"
                onClick={() => {
                  setInstantFallback((v) => !v);
                  setReloadNonce((n) => n + 1);
                }}
                className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors ${
                  showInstant
                    ? "bg-[var(--accent-orange-soft)] text-[var(--accent-orange-ink)]"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                }`}
              >
                <Eye className="size-3" />
                <span className="hidden md:inline">
                  {showInstant ? "Live Preview" : "Live Preview"}
                </span>
              </button>
            </HintTooltip>
          )}
          {!previewUrl && showInstant && (
            <HintTooltip label="Boot full Node/WebContainer dev server" side="top">
              <button
                type="button"
                onClick={onRunProject}
                className="flex items-center gap-1 rounded bg-[#FF6B00] px-1.5 py-0.5 text-[11px] font-semibold text-[#050505] hover:opacity-90"
              >
                <Play className="size-3" />
                <span className="hidden lg:inline">Run Server</span>
              </button>
            </HintTooltip>
          )}

          <HintTooltip label="Desktop viewport" shortcut="100%" side="top">
            <button
              type="button"
              aria-label="Desktop viewport"
              onClick={() => setViewport("desktop")}
              className={`rounded p-1 transition-colors ${
                viewport === "desktop"
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
              }`}
            >
              <Monitor className="size-3.5" />
            </button>
          </HintTooltip>
          <HintTooltip label="Tablet viewport" shortcut="768px" side="top">
            <button
              type="button"
              aria-label="Tablet viewport"
              onClick={() => setViewport("tablet")}
              className={`rounded p-1 transition-colors ${
                viewport === "tablet"
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
              }`}
            >
              <Tablet className="size-3.5" />
            </button>
          </HintTooltip>
          <HintTooltip label="Mobile viewport" shortcut="390px" side="top">
            <button
              type="button"
              aria-label="Mobile viewport"
              onClick={() => setViewport("mobile")}
              className={`rounded p-1 transition-colors ${
                viewport === "mobile"
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
              }`}
            >
              <Smartphone className="size-3.5" />
            </button>
          </HintTooltip>

          {(previewUrl || showInstant) && (
            <HintTooltip label="Reload preview frame" side="top">
              <button
                type="button"
                aria-label="Reload preview"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="rounded p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <RefreshCw className="size-3.5" />
              </button>
            </HintTooltip>
          )}

          {previewUrl && (
            <HintTooltip label="Open preview in new tab" side="top">
              <a
                href={previewUrl}
                target="_blank"
                rel="noreferrer"
                aria-label="Open preview in new tab"
                className="rounded p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <ExternalLink className="size-3.5" />
              </a>
            </HintTooltip>
          )}
        </div>
      </div>

      <div className="flex flex-1 min-h-0 items-center justify-center overflow-auto bg-[var(--surface-void)] p-2">
        {previewUrl ? (
          <iframe
            key={`${previewUrl}-${reloadNonce}`}
            src={previewUrl}
            title="WebContainer Live Preview"
            sandbox="allow-scripts allow-forms allow-same-origin allow-modals"
            referrerPolicy="no-referrer"
            style={{ width: frameWidth }}
            className="h-full rounded-md border border-border bg-white transition-[width] duration-200"
            allow="cross-origin-isolated"
          />
        ) : showInstant ? (
          <iframe
            key={`instant-${reloadNonce}`}
            srcDoc={instantSrcDoc}
            title="Instant Static Preview"
            sandbox="allow-scripts"
            style={{ width: frameWidth }}
            className="h-full rounded-md border border-border bg-background transition-[width] duration-200"
          />
        ) : (
          <div className="flex max-w-xs flex-col items-center gap-3 text-center">
            {status === "booting" ||
            status === "mounting" ||
            status === "installing" ||
            status === "starting" ? (
              <>
                <Loader2 className="size-6 animate-spin text-[var(--accent-orange)]" />
                <div className="space-y-1">
                  <p className="text-sm font-medium capitalize text-foreground">
                    {status === "installing"
                      ? "Installing npm dependencies..."
                      : status === "booting"
                        ? "Booting WebContainer..."
                        : status === "mounting"
                          ? "Mounting workspace files..."
                          : "Starting dev server..."}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    First install runs inside your browser sandbox and streams
                    logs in the Terminal pane.
                  </p>
                </div>
              </>
            ) : status === "error" || status === "unsupported" ? (
              <>
                <p className="text-sm font-medium text-destructive">
                  {status === "unsupported"
                    ? "WebContainer unavailable in this context"
                    : "Sandbox failed to start"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {errorMessage ?? "Check the Terminal pane for details."}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onRunProject}
                    className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
                  >
                    <Play className="size-3.5" />
                    Retry Run
                  </button>
                  <button
                    type="button"
                    onClick={() => setInstantFallback(true)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-[var(--accent-orange)]"
                  >
                    <Eye className="size-3.5" />
                    Instant Preview
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm font-medium text-foreground">
                  Live preview is paused
                </p>
                <p className="text-xs text-muted-foreground">
                  Boot the in-browser Node.js container for full Vite HMR, or
                  open Instant Static Preview.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onRunProject}
                    className="glow-cta inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-[#050505] transition-all duration-150 hover:-translate-y-[1px]"
                  >
                    <Play className="size-3.5" />
                    Run Project
                  </button>
                  <button
                    type="button"
                    onClick={() => setInstantFallback(true)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-all duration-150 hover:border-[var(--accent-orange)]/75 hover:bg-secondary/75"
                  >
                    <Eye className="size-3.5" />
                    Static Preview
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
