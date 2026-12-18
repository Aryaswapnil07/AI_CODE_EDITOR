"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";

export type ThemeMode = "dark" | "light";

export interface ThemeTransitionOrigin {
  x: number;
  y: number;
}

const THEME_STORAGE_KEY = "aethercode.theme.v1";
const TRANSITION_DURATION_MS = 560;
const TRANSITION_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

const listeners = new Set<() => void>();

function readClientTheme(): ThemeMode {
  if (typeof window === "undefined") return "dark";
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function getServerTheme(): ThemeMode {
  return "dark";
}

function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_STORAGE_KEY) listener();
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

function applyThemeToDom(theme: ThemeMode) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.remove("dark", "light");
  root.classList.add(theme);
  root.style.colorScheme = theme;
}

function resolveOrigin(origin?: ThemeTransitionOrigin): {
  x: number;
  y: number;
  endRadius: number;
} {
  if (typeof window === "undefined") {
    return { x: 0, y: 0, endRadius: 0 };
  }
  const x =
    typeof origin?.x === "number" && Number.isFinite(origin.x)
      ? origin.x
      : window.innerWidth / 2;
  const y =
    typeof origin?.y === "number" && Number.isFinite(origin.y)
      ? origin.y
      : window.innerHeight / 2;
  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );
  return { x, y, endRadius };
}

export function getClickOrigin(
  event?: { clientX?: number; clientY?: number; currentTarget?: EventTarget | null }
): ThemeTransitionOrigin | undefined {
  if (typeof window === "undefined" || !event) return undefined;
  if (
    typeof event.clientX === "number" &&
    typeof event.clientY === "number" &&
    (event.clientX !== 0 || event.clientY !== 0)
  ) {
    return { x: event.clientX, y: event.clientY };
  }
  if (event.currentTarget instanceof Element) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  }
  return undefined;
}

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
}

interface DocumentWithViewTransition {
  startViewTransition?: (cb: () => void) => ViewTransitionLike;
}

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (next: ThemeMode, origin?: ThemeTransitionOrigin) => void;
  toggleTheme: (origin?: ThemeTransitionOrigin) => void;
}

const ThemeCtx = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useSyncExternalStore(
    subscribeTheme,
    readClientTheme,
    getServerTheme
  );

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  const commitTheme = useCallback((next: ThemeMode) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota errors
    }
    applyThemeToDom(next);
    for (const listener of listeners) {
      listener();
    }
  }, []);

  const setTheme = useCallback(
    (next: ThemeMode, origin?: ThemeTransitionOrigin) => {
      if (typeof window === "undefined" || next === readClientTheme()) {
        commitTheme(next);
        return;
      }

      const prefersReducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;

      if (prefersReducedMotion) {
        commitTheme(next);
        return;
      }

      const { x, y, endRadius } = resolveOrigin(origin);
      const doc = document as Document & DocumentWithViewTransition;

      if (typeof doc.startViewTransition === "function") {
        const root = document.documentElement;
        root.classList.add("theme-transitioning");

        let transition: ViewTransitionLike;
        try {
          transition = doc.startViewTransition(() => {
            flushSync(() => {
              commitTheme(next);
            });
          });
        } catch {
          root.classList.remove("theme-transitioning");
          commitTheme(next);
          return;
        }

        transition.ready
          .then(() => {
            root.animate(
              {
                clipPath: [
                  `circle(0px at ${x}px ${y}px)`,
                  `circle(${endRadius}px at ${x}px ${y}px)`,
                ],
              },
              {
                duration: TRANSITION_DURATION_MS,
                easing: TRANSITION_EASING,
                pseudoElement: "::view-transition-new(root)",
              }
            );
          })
          .catch(() => {
            // Ignore interrupted transitions
          });

        transition.finished
          .finally(() => {
            root.classList.remove("theme-transitioning");
          })
          .catch(() => {
            // Ignore interrupted transitions
          });
        return;
      }

      // Fallback radial circle wipe for browsers without View Transitions API
      const overlay = document.createElement("div");
      overlay.setAttribute("aria-hidden", "true");
      overlay.style.position = "fixed";
      overlay.style.inset = "0";
      overlay.style.zIndex = "99999";
      overlay.style.pointerEvents = "none";
      overlay.style.backgroundColor = next === "dark" ? "#0a0a0a" : "#ffffff";
      overlay.style.clipPath = `circle(0px at ${x}px ${y}px)`;
      document.body.appendChild(overlay);

      const expand = overlay.animate(
        [
          { clipPath: `circle(0px at ${x}px ${y}px)` },
          { clipPath: `circle(${endRadius}px at ${x}px ${y}px)` },
        ],
        {
          duration: TRANSITION_DURATION_MS,
          easing: TRANSITION_EASING,
          fill: "forwards",
        }
      );

      expand.onfinish = () => {
        commitTheme(next);
        const fade = overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 160,
          easing: "ease-out",
          fill: "forwards",
        });
        fade.onfinish = () => overlay.remove();
      };
    },
    [commitTheme]
  );

  const toggleTheme = useCallback(
    (origin?: ThemeTransitionOrigin) => {
      setTheme(readClientTheme() === "dark" ? "light" : "dark", origin);
    },
    [setTheme]
  );

  return (
    <ThemeCtx.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeCtx.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeCtx);
  if (!ctx) {
    throw new Error("useTheme must be used inside ThemeProvider");
  }
  return ctx;
}
