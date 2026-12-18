import type { Metadata } from "next";
import { MotionProvider } from "@/components/MotionProvider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/state/ThemeContext";
import "./globals.css";

export const metadata: Metadata = {
  title: "AetherCode — Browser AI Code Editor",
  description:
    "Browser-native AI Code Editor with Monaco, WebContainer runtime, streaming Ollama/Gemini chat, Cmd+K inline diffs, and autonomous agent mode.",
};

const themeInitScript = `(function(){try{var t=localStorage.getItem("aethercode.theme.v1");var r=document.documentElement;if(t==="light"){r.classList.remove("dark");r.classList.add("light");r.style.colorScheme="light";}else{r.classList.remove("light");r.classList.add("dark");r.style.colorScheme="dark";}}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="dark h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-full bg-background text-foreground flex flex-col">
        <ThemeProvider>
          <MotionProvider>
            <TooltipProvider delay={180}>{children}</TooltipProvider>
          </MotionProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
