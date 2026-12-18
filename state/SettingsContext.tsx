"use client";

import {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { LLMProviderId } from "@/providers/types";

export interface EditorSettings {
  provider: LLMProviderId;
  model: string;
  ollamaUrl: string;
  geminiApiKey: string;
  temperature: number;
  autocompleteEnabled: boolean;
  agentApprovalMode: boolean;
  agentMaxIterations: number;
}

const STORAGE_KEY = "aethercode.settings.v1";

export const DEFAULT_SETTINGS: EditorSettings = {
  provider: "ollama",
  model: "qwen2.5-coder:3b",
  ollamaUrl: "http://localhost:11434",
  geminiApiKey: "",
  temperature: 0.2,
  autocompleteEnabled: true,
  agentApprovalMode: true,
  agentMaxIterations: 8,
};

let cachedRaw: string | null = null;
let cachedParsed: EditorSettings = DEFAULT_SETTINGS;
const listeners = new Set<() => void>();

function readClientSettings(): EditorSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) return cachedParsed;
    cachedRaw = raw;
    if (!raw) {
      cachedParsed = DEFAULT_SETTINGS;
      return cachedParsed;
    }
    cachedParsed = {
      ...DEFAULT_SETTINGS,
      ...(JSON.parse(raw) as Partial<EditorSettings>),
    };
    return cachedParsed;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function getServerSettings(): EditorSettings {
  return DEFAULT_SETTINGS;
}

function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) listener();
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

function notifySettingsListeners() {
  for (const listener of listeners) {
    listener();
  }
}

interface SettingsContextValue {
  settings: EditorSettings;
  updateSettings: (patch: Partial<EditorSettings>) => void;
  resetSettings: () => void;
}

const SettingsCtx = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const settings = useSyncExternalStore(
    subscribeSettings,
    readClientSettings,
    getServerSettings
  );

  const updateSettings = useCallback((patch: Partial<EditorSettings>) => {
    const current = readClientSettings();
    const next = { ...current, ...patch };
    try {
      const serialized = JSON.stringify(next);
      window.localStorage.setItem(STORAGE_KEY, serialized);
      cachedRaw = serialized;
      cachedParsed = next;
    } catch {
      // Ignore storage quota errors
    }
    notifySettingsListeners();
  }, []);

  const resetSettings = useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      cachedRaw = null;
      cachedParsed = DEFAULT_SETTINGS;
    } catch {
      // Ignore
    }
    notifySettingsListeners();
  }, []);

  return (
    <SettingsCtx.Provider value={{ settings, updateSettings, resetSettings }}>
      {children}
    </SettingsCtx.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsCtx);
  if (!ctx) throw new Error("useSettings must be used inside SettingsProvider");
  return ctx;
}
