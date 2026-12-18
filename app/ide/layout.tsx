import type { ReactNode } from "react";
import { SettingsProvider } from "@/state/SettingsContext";

export default function IdeLayout({ children }: { children: ReactNode }) {
  return <SettingsProvider>{children}</SettingsProvider>;
}
