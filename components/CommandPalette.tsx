"use client";

import React, { useEffect } from "react";
import {
  FileCode2,
  FolderTree,
  Globe,
  Play,
  RotateCw,
  Save,
  Settings2,
  Sparkles,
  Square,
  SunMoon,
  TerminalSquare,
} from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { useEditor, useEditorDispatch } from "@/state/EditorContext";
import { useTheme } from "@/state/ThemeContext";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaveActive: () => void;
  onRunProject: () => void;
  onStopProject: () => void;
  onOpenSettings: () => void;
  onFixWithAi: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  onSaveActive,
  onRunProject,
  onStopProject,
  onOpenSettings,
  onFixWithAi,
}: CommandPaletteProps) {
  const { filePaths } = useEditor();
  const dispatch = useEditorDispatch();
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onOpenChange, open]);

  const runAndClose = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <Command className="border border-border bg-card text-foreground">
        <CommandInput placeholder="Type a command or open a file..." />
        <CommandList>
          <CommandEmpty>No matching commands or files.</CommandEmpty>

          <CommandGroup heading="Workspace Actions">
            <CommandItem onSelect={() => runAndClose(onSaveActive)}>
              <Save className="mr-2 size-4 text-foreground" />
              <span>Save Active File</span>
              <CommandShortcut>Ctrl+S</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(onRunProject)}>
              <Play className="mr-2 size-4 text-[var(--accent-orange)]" />
              <span>Run / Restart WebContainer</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(onStopProject)}>
              <Square className="mr-2 size-4 text-destructive" />
              <span>Stop Dev Server</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(onFixWithAi)}>
              <Sparkles className="mr-2 size-4 text-[var(--accent-orange-ink)]" />
              <span>Fix Build Errors with AI</span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(toggleTheme)}>
              <SunMoon className="mr-2 size-4 text-[var(--accent-orange-ink)]" />
              <span>
                Switch to {theme === "dark" ? "Light" : "Dark"} Theme
              </span>
            </CommandItem>
            <CommandItem onSelect={() => runAndClose(onOpenSettings)}>
              <Settings2 className="mr-2 size-4 text-muted-foreground" />
              <span>Open IDE & AI Settings</span>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          <CommandGroup heading="Toggle Panels">
            <CommandItem
              onSelect={() =>
                runAndClose(() =>
                  dispatch({ type: "togglePanel", panel: "explorer" })
                )
              }
            >
              <FolderTree className="mr-2 size-4" />
              <span>Toggle Explorer Sidebar</span>
            </CommandItem>
            <CommandItem
              onSelect={() =>
                runAndClose(() =>
                  dispatch({ type: "togglePanel", panel: "terminal" })
                )
              }
            >
              <TerminalSquare className="mr-2 size-4" />
              <span>Toggle Terminal Pane</span>
            </CommandItem>
            <CommandItem
              onSelect={() =>
                runAndClose(() =>
                  dispatch({ type: "togglePanel", panel: "preview" })
                )
              }
            >
              <Globe className="mr-2 size-4" />
              <span>Toggle Live Preview Pane</span>
            </CommandItem>
            <CommandItem
              onSelect={() =>
                runAndClose(() =>
                  dispatch({ type: "togglePanel", panel: "chat" })
                )
              }
            >
              <RotateCw className="mr-2 size-4" />
              <span>Toggle AI Assistant Pane</span>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          <CommandGroup heading="Open File">
            {filePaths.map((filePath) => (
              <CommandItem
                key={filePath}
                value={filePath}
                onSelect={() =>
                  runAndClose(() => dispatch({ type: "open", path: filePath }))
                }
              >
                <FileCode2 className="mr-2 size-4 text-[var(--accent-orange-ink)]" />
                <span className="font-mono text-xs">{filePath}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
