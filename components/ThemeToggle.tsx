"use client";

import { Moon, Sun } from "lucide-react";
import { HintTooltip } from "@/components/HintTooltip";
import { Button } from "@/components/ui/button";
import { getClickOrigin, useTheme } from "@/state/ThemeContext";

interface ThemeToggleProps {
  compact?: boolean;
  showLabel?: boolean;
}

export function ThemeToggle({
  compact = false,
  showLabel = false,
}: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  const tooltipLabel = isDark
    ? "Switch to Light theme"
    : "Switch to Dark theme";
  const tooltipShortcut = isDark ? "White · Orange" : "Black · Orange";

  if (compact) {
    return (
      <HintTooltip label={tooltipLabel} shortcut={tooltipShortcut}>
        <button
          type="button"
          onClick={(e) => toggleTheme(getClickOrigin(e))}
          aria-label={
            isDark
              ? "Switch to Light theme (White, Orange, Black)"
              : "Switch to Dark theme (Black, White, Orange)"
          }
          className="group flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-xs text-muted-foreground transition-all duration-150 hover:border-[var(--accent-orange)]/70 hover:bg-secondary/75 hover:text-foreground"
        >
          {isDark ? (
            <Sun className="size-3.5 text-[var(--accent-orange-ink)] transition-transform duration-200 group-hover:rotate-45" />
          ) : (
            <Moon className="size-3.5 text-[var(--accent-orange-ink)] transition-transform duration-200 group-hover:-rotate-12" />
          )}
          {showLabel && (
            <span className="hidden sm:inline">
              {isDark ? "Light" : "Dark"}
            </span>
          )}
        </button>
      </HintTooltip>
    );
  }

  return (
    <HintTooltip label={tooltipLabel} shortcut={tooltipShortcut}>
      <Button
        type="button"
        variant="outline"
        onClick={(e) => toggleTheme(getClickOrigin(e))}
        aria-label={
          isDark
            ? "Switch to Light theme (White, Orange, Black)"
            : "Switch to Dark theme (Black, White, Orange)"
        }
        className="group h-10 gap-2 border-border bg-card px-3 text-xs text-foreground transition-all duration-150 hover:border-[var(--accent-orange)]/70 hover:bg-secondary/70"
      >
        {isDark ? (
          <Sun className="size-3.5 text-[var(--accent-orange-ink)] transition-transform duration-200 group-hover:rotate-45" />
        ) : (
          <Moon className="size-3.5 text-[var(--accent-orange-ink)] transition-transform duration-200 group-hover:-rotate-12" />
        )}
        {showLabel && <span>{isDark ? "Light" : "Dark"}</span>}
      </Button>
    </HintTooltip>
  );
}
