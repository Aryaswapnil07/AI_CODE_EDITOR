"use client";

import {
  createContext,
  useContext,
  useReducer,
  type Dispatch,
  type ReactNode,
} from "react";
import { normalizeProjectPath } from "@/lib/pathGuard";

export interface PendingDiffItem {
  id: string;
  path: string;
  originalContent: string;
  newContent: string;
  source: "chat" | "agent" | "cmdk";
  summary?: string;
}

export interface EditorSelection {
  path: string;
  startLine: number;
  endLine: number;
  text: string;
}

export interface EditorPanelsState {
  explorer: boolean;
  terminal: boolean;
  preview: boolean;
  chat: boolean;
}

export interface EditorState {
  projectId: string;
  openTabs: string[];
  activeFile: string | null;
  dirty: Record<string, boolean>;
  filePaths: string[];
  emptyFolders: string[];
  pendingDiffs: PendingDiffItem[];
  activeDiffId: string | null;
  panels: EditorPanelsState;
  bottomTab: "terminal" | "problems";
  selection: EditorSelection | null;
}

export type EditorAction =
  | { type: "hydrate"; filePaths: string[]; activeFile?: string | null }
  | { type: "open"; path: string }
  | { type: "close"; path: string }
  | { type: "markDirty"; path: string; dirty: boolean }
  | { type: "addFile"; path: string; open?: boolean }
  | { type: "addFolder"; path: string }
  | { type: "renamePath"; oldPath: string; newPath: string; isFolder: boolean }
  | { type: "deletePath"; path: string; isFolder: boolean }
  | { type: "stageDiffs"; diffs: PendingDiffItem[] }
  | { type: "selectDiff"; id: string | null }
  | { type: "resolveDiff"; id: string }
  | { type: "clearDiffs" }
  | { type: "togglePanel"; panel: keyof EditorPanelsState }
  | { type: "setPanel"; panel: keyof EditorPanelsState; open: boolean }
  | { type: "setBottomTab"; tab: "terminal" | "problems" }
  | { type: "setSelection"; selection: EditorSelection | null };

function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "hydrate": {
      const uniquePaths = Array.from(
        new Set(action.filePaths.map(normalizeProjectPath).filter(Boolean))
      ).sort();
      const preferred =
        action.activeFile && uniquePaths.includes(normalizeProjectPath(action.activeFile))
          ? normalizeProjectPath(action.activeFile)
          : uniquePaths.find((p) => p.endsWith("App.tsx") || p.endsWith("App.jsx")) ??
            uniquePaths[0] ??
            null;
      return {
        ...state,
        filePaths: uniquePaths,
        activeFile: preferred,
        openTabs: preferred ? [preferred] : [],
        dirty: {},
      };
    }

    case "open": {
      const clean = normalizeProjectPath(action.path);
      if (!clean) return state;
      const openTabs = state.openTabs.includes(clean)
        ? state.openTabs
        : [...state.openTabs, clean];
      const filePaths = state.filePaths.includes(clean)
        ? state.filePaths
        : [...state.filePaths, clean].sort();
      return { ...state, openTabs, activeFile: clean, filePaths };
    }

    case "close": {
      const clean = normalizeProjectPath(action.path);
      const openTabs = state.openTabs.filter((p) => p !== clean);
      const activeFile =
        state.activeFile === clean ? (openTabs.at(-1) ?? null) : state.activeFile;
      return { ...state, openTabs, activeFile };
    }

    case "markDirty": {
      const clean = normalizeProjectPath(action.path);
      if (Boolean(state.dirty[clean]) === action.dirty) return state;
      return {
        ...state,
        dirty: { ...state.dirty, [clean]: action.dirty },
      };
    }

    case "addFile": {
      const clean = normalizeProjectPath(action.path);
      if (!clean) return state;
      const filePaths = state.filePaths.includes(clean)
        ? state.filePaths
        : [...state.filePaths, clean].sort();
      const openTabs =
        action.open !== false && !state.openTabs.includes(clean)
          ? [...state.openTabs, clean]
          : state.openTabs;
      const activeFile = action.open !== false ? clean : state.activeFile;
      return { ...state, filePaths, openTabs, activeFile };
    }

    case "addFolder": {
      const clean = normalizeProjectPath(action.path);
      if (!clean || state.emptyFolders.includes(clean)) return state;
      return { ...state, emptyFolders: [...state.emptyFolders, clean] };
    }

    case "renamePath": {
      const oldClean = normalizeProjectPath(action.oldPath);
      const newClean = normalizeProjectPath(action.newPath);
      if (!oldClean || !newClean || oldClean === newClean) return state;

      const remap = (p: string): string => {
        if (!action.isFolder) return p === oldClean ? newClean : p;
        if (p === oldClean) return newClean;
        if (p.startsWith(`${oldClean}/`)) {
          return `${newClean}${p.slice(oldClean.length)}`;
        }
        return p;
      };

      const filePaths = Array.from(new Set(state.filePaths.map(remap))).sort();
      const openTabs = Array.from(new Set(state.openTabs.map(remap)));
      const emptyFolders = Array.from(new Set(state.emptyFolders.map(remap)));
      const activeFile = state.activeFile ? remap(state.activeFile) : null;

      const dirty: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(state.dirty)) {
        dirty[remap(k)] = v;
      }

      return { ...state, filePaths, openTabs, emptyFolders, activeFile, dirty };
    }

    case "deletePath": {
      const clean = normalizeProjectPath(action.path);
      const matches = (p: string) =>
        action.isFolder ? p === clean || p.startsWith(`${clean}/`) : p === clean;

      const filePaths = state.filePaths.filter((p) => !matches(p));
      const openTabs = state.openTabs.filter((p) => !matches(p));
      const emptyFolders = state.emptyFolders.filter((p) => !matches(p));
      const activeFile =
        state.activeFile && matches(state.activeFile)
          ? (openTabs.at(-1) ?? filePaths[0] ?? null)
          : state.activeFile;

      const dirty: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(state.dirty)) {
        if (!matches(k)) dirty[k] = v;
      }

      return { ...state, filePaths, openTabs, emptyFolders, activeFile, dirty };
    }

    case "stageDiffs": {
      if (action.diffs.length === 0) return state;
      const byPath = new Map(state.pendingDiffs.map((d) => [d.path, d]));
      for (const d of action.diffs) {
        byPath.set(d.path, d);
      }
      const pendingDiffs = Array.from(byPath.values());
      const firstAdded = action.diffs[0];
      return {
        ...state,
        pendingDiffs,
        activeDiffId: firstAdded?.id ?? pendingDiffs[0]?.id ?? null,
      };
    }

    case "selectDiff":
      return { ...state, activeDiffId: action.id };

    case "resolveDiff": {
      const pendingDiffs = state.pendingDiffs.filter((d) => d.id !== action.id);
      const activeDiffId =
        state.activeDiffId === action.id
          ? (pendingDiffs[0]?.id ?? null)
          : state.activeDiffId;
      return { ...state, pendingDiffs, activeDiffId };
    }

    case "clearDiffs":
      return { ...state, pendingDiffs: [], activeDiffId: null };

    case "togglePanel":
      return {
        ...state,
        panels: { ...state.panels, [action.panel]: !state.panels[action.panel] },
      };

    case "setPanel":
      return {
        ...state,
        panels: { ...state.panels, [action.panel]: action.open },
      };

    case "setBottomTab":
      return { ...state, bottomTab: action.tab };

    case "setSelection":
      return { ...state, selection: action.selection };
  }
}

const EditorStateCtx = createContext<EditorState | null>(null);
const EditorDispatchCtx = createContext<Dispatch<EditorAction> | null>(null);

export function EditorProvider({
  projectId,
  initialPaths,
  initialActiveFile,
  children,
}: {
  projectId: string;
  initialPaths: string[];
  initialActiveFile?: string | null;
  children: ReactNode;
}) {
  const uniquePaths = Array.from(
    new Set(initialPaths.map(normalizeProjectPath).filter(Boolean))
  ).sort();
  const resolvedActive =
    initialActiveFile && uniquePaths.includes(normalizeProjectPath(initialActiveFile))
      ? normalizeProjectPath(initialActiveFile)
      : uniquePaths.find((p) => p.endsWith("App.tsx") || p.endsWith("App.jsx")) ??
        uniquePaths[0] ??
        null;

  const [state, dispatch] = useReducer(editorReducer, {
    projectId,
    openTabs: resolvedActive ? [resolvedActive] : [],
    activeFile: resolvedActive,
    dirty: {},
    filePaths: uniquePaths,
    emptyFolders: [],
    pendingDiffs: [],
    activeDiffId: null,
    panels: {
      explorer: true,
      terminal: true,
      preview: true,
      chat: true,
    },
    bottomTab: "terminal",
    selection: null,
  });

  return (
    <EditorStateCtx.Provider value={state}>
      <EditorDispatchCtx.Provider value={dispatch}>
        {children}
      </EditorDispatchCtx.Provider>
    </EditorStateCtx.Provider>
  );
}

export function useEditor() {
  const ctx = useContext(EditorStateCtx);
  if (!ctx) throw new Error("useEditor must be used inside EditorProvider");
  return ctx;
}

export function useEditorDispatch() {
  const ctx = useContext(EditorDispatchCtx);
  if (!ctx) throw new Error("useEditorDispatch must be used inside EditorProvider");
  return ctx;
}
