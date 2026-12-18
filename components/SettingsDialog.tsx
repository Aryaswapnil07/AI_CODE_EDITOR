"use client";

import React from "react";
import { Moon, RotateCcw, Settings2, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { LLMProviderId } from "@/providers/types";
import { useSettings } from "@/state/SettingsContext";
import { getClickOrigin, useTheme } from "@/state/ThemeContext";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

const PROVIDER_ITEMS: Array<{ label: string; value: LLMProviderId }> = [
  { label: "Ollama (Local)", value: "ollama" },
  { label: "Browser AI (WebGPU Qwen2.5-Coder)", value: "webllm" },
  { label: "Google Gemini (Cloud)", value: "gemini" },
  { label: "Sandbox AI (Offline Demo)", value: "demo" },
];

export function SettingsDialog({ open, onClose }: SettingsDialogProps) {
  const { settings, updateSettings, resetSettings } = useSettings();
  const { theme, setTheme } = useTheme();

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent className="border-border bg-card sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Settings2 className="size-4 text-[var(--accent-orange)]" />
            IDE & AI Settings
          </DialogTitle>
          <DialogDescription>
            Configure appearance theme, local Ollama endpoint, inline
            suggestions, and autonomous agent guardrails.
          </DialogDescription>
        </DialogHeader>

        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel>Theme Palette</FieldLabel>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={(e) => setTheme("dark", getClickOrigin(e))}
                className={`flex h-10 items-center justify-center gap-2 rounded-lg border text-xs font-medium transition-colors ${
                  theme === "dark"
                    ? "border-[#FF6B00] bg-[#0A0A0A] text-white shadow-[0_0_0_1px_#FF6B00]"
                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                <Moon className="size-3.5 text-[#FF8A3D]" />
                <span>Dark (Black · White · Orange)</span>
              </button>
              <button
                type="button"
                onClick={(e) => setTheme("light", getClickOrigin(e))}
                className={`flex h-10 items-center justify-center gap-2 rounded-lg border text-xs font-medium transition-colors ${
                  theme === "light"
                    ? "border-[#FF6B00] bg-white text-[#0A0A0A] shadow-[0_0_0_1px_#FF6B00]"
                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                <Sun className="size-3.5 text-[#D94E00]" />
                <span>Light (White · Orange · Black)</span>
              </button>
            </div>
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel>Provider</FieldLabel>
              <Select
                items={PROVIDER_ITEMS}
                value={settings.provider}
                onValueChange={(val) => {
                  if (val) {
                    updateSettings({ provider: val as LLMProviderId });
                  }
                }}
              >
                <SelectTrigger className="h-9 w-full bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {PROVIDER_ITEMS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel htmlFor="settings-model-id">Model ID</FieldLabel>
              <Input
                id="settings-model-id"
                value={settings.model}
                onChange={(e) => updateSettings({ model: e.target.value })}
                className="h-9 bg-background font-mono text-xs"
              />
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor="settings-ollama-url">Ollama URL</FieldLabel>
            <Input
              id="settings-ollama-url"
              value={settings.ollamaUrl}
              onChange={(e) => updateSettings({ ollamaUrl: e.target.value })}
              placeholder="http://localhost:11434"
              className="h-9 bg-background font-mono text-xs"
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="settings-gemini-key">
              Gemini API Key (optional browser override)
            </FieldLabel>
            <Input
              id="settings-gemini-key"
              type="password"
              value={settings.geminiApiKey}
              onChange={(e) => updateSettings({ geminiApiKey: e.target.value })}
              placeholder="Stored only in this browser's localStorage"
              className="h-9 bg-background font-mono text-xs"
            />
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field>
              <div className="flex items-center justify-between">
                <FieldLabel>Temperature</FieldLabel>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {settings.temperature.toFixed(1)}
                </span>
              </div>
              <Slider
                value={settings.temperature}
                min={0}
                max={1}
                step={0.1}
                onValueChange={(val) =>
                  updateSettings({
                    temperature: Number(Array.isArray(val) ? val[0] : val),
                  })
                }
              />
            </Field>

            <Field>
              <div className="flex items-center justify-between">
                <FieldLabel>Agent Max Steps</FieldLabel>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {settings.agentMaxIterations}
                </span>
              </div>
              <Slider
                value={settings.agentMaxIterations}
                min={2}
                max={12}
                step={1}
                onValueChange={(val) =>
                  updateSettings({
                    agentMaxIterations: Number(
                      Array.isArray(val) ? val[0] : val
                    ),
                  })
                }
              />
            </Field>
          </div>

          <Separator />

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-background/70 p-3.5">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <FieldLabel htmlFor="switch-autocomplete">
                  Ghost-text inline suggestions
                </FieldLabel>
                <FieldDescription className="text-xs">
                  Fill-in-the-middle completions while typing (320ms debounce)
                </FieldDescription>
              </div>
              <Switch
                id="switch-autocomplete"
                checked={settings.autocompleteEnabled}
                onCheckedChange={(checked) =>
                  updateSettings({ autocompleteEnabled: checked })
                }
              />
            </div>

            <Separator />

            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <FieldLabel htmlFor="switch-approval">
                  Agent approval mode
                </FieldLabel>
                <FieldDescription className="text-xs">
                  Require diff &amp; command approval before modifying files or
                  running npm
                </FieldDescription>
              </div>
              <Switch
                id="switch-approval"
                checked={settings.agentApprovalMode}
                onCheckedChange={(checked) =>
                  updateSettings({ agentApprovalMode: checked })
                }
              />
            </div>
          </div>
        </FieldGroup>

        <DialogFooter className="sm:justify-between">
          <Button
            type="button"
            variant="outline"
            className="h-9"
            onClick={resetSettings}
          >
            <RotateCcw data-icon="inline-start" />
            Reset Defaults
          </Button>
          <Button
            type="button"
            className="glow-cta h-9 border-0 font-semibold text-[#050505]"
            onClick={onClose}
          >
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
