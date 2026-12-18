"use client";

import type { ReactElement } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface HintTooltipProps {
  label: string;
  shortcut?: string;
  side?: "top" | "bottom" | "left" | "right";
  children: ReactElement;
}

export function HintTooltip({
  label,
  shortcut,
  side = "bottom",
  children,
}: HintTooltipProps) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent
        side={side}
        sideOffset={6}
        className="border border-border/40 bg-foreground px-2.5 py-1 text-[11px] font-medium text-background shadow-lg"
      >
        <span>{label}</span>
        {shortcut && (
          <kbd className="rounded bg-[#FF6B00] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#050505]">
            {shortcut}
          </kbd>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
