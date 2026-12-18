"use client";

import {
  createContext,
  useContext,
  useReducer,
  type Dispatch,
  type ReactNode,
} from "react";

export type ContainerStatus =
  | "idle"
  | "booting"
  | "mounting"
  | "installing"
  | "starting"
  | "running"
  | "stopped"
  | "error"
  | "unsupported";

export interface RunState {
  status: ContainerStatus;
  previewUrl: string | null;
  previewPort: number | null;
  errorMessage: string | null;
  terminalErrors: string[];
  crossOriginIsolated: boolean | null;
}

export type RunAction =
  | { type: "setStatus"; status: ContainerStatus; errorMessage?: string | null }
  | { type: "setPreview"; url: string | null; port?: number | null }
  | { type: "pushTerminalError"; line: string }
  | { type: "clearTerminalErrors" }
  | { type: "setCrossOriginIsolated"; isolated: boolean };

function runReducer(state: RunState, action: RunAction): RunState {
  switch (action.type) {
    case "setStatus":
      return {
        ...state,
        status: action.status,
        errorMessage:
          action.errorMessage !== undefined
            ? action.errorMessage
            : action.status === "error"
              ? state.errorMessage
              : null,
      };
    case "setPreview":
      return {
        ...state,
        previewUrl: action.url,
        previewPort: action.port ?? state.previewPort,
      };
    case "pushTerminalError": {
      const trimmed = action.line.trim();
      if (!trimmed) return state;
      const next = [...state.terminalErrors, trimmed].slice(-40);
      return { ...state, terminalErrors: next };
    }
    case "clearTerminalErrors":
      return { ...state, terminalErrors: [] };
    case "setCrossOriginIsolated":
      return { ...state, crossOriginIsolated: action.isolated };
  }
}

const RunStateCtx = createContext<RunState | null>(null);
const RunDispatchCtx = createContext<Dispatch<RunAction> | null>(null);

export function RunProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(runReducer, {
    status: "idle",
    previewUrl: null,
    previewPort: null,
    errorMessage: null,
    terminalErrors: [],
    crossOriginIsolated: null,
  });

  return (
    <RunStateCtx.Provider value={state}>
      <RunDispatchCtx.Provider value={dispatch}>
        {children}
      </RunDispatchCtx.Provider>
    </RunStateCtx.Provider>
  );
}

export function useRun() {
  const ctx = useContext(RunStateCtx);
  if (!ctx) throw new Error("useRun must be used inside RunProvider");
  return ctx;
}

export function useRunDispatch() {
  const ctx = useContext(RunDispatchCtx);
  if (!ctx) throw new Error("useRunDispatch must be used inside RunProvider");
  return ctx;
}
