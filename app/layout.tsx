import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { MotionProvider } from "@/components/MotionProvider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/state/ThemeContext";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

const siteUrl =
  process.env.SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "https://ai-code-editor-rho.vercel.app");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "AetherCode — Browser AI Code Editor",
    template: "%s | AetherCode",
  },
  description:
    "Browser-native AI Code Editor with Monaco, WebContainer runtime, multi-language Python/Java/C/JS/TS/Next.js runners, streaming Ollama/Gemini chat, Cmd+K inline diffs, and zero-trust developer authentication.",
  openGraph: {
    type: "website",
    siteName: "AetherCode",
    title: "AetherCode — Browser AI Code Editor",
    description:
      "Browser-native AI Code Editor with Monaco, WebContainer runtime, multi-language runners, and local/cloud AI coding workflows.",
  },
  twitter: {
    card: "summary_large_image",
    title: "AetherCode — Browser AI Code Editor",
    description:
      "Browser-native AI Code Editor with Monaco, WebContainer runtime, multi-language runners, and AI coding workflows.",
  },
};

const themeInitScript = `(function(){try{var t=localStorage.getItem("aethercode.theme.v1");var r=document.documentElement;if(t==="light"){r.classList.remove("dark");r.classList.add("light");r.style.colorScheme="light";}else{r.classList.remove("light");r.classList.add("dark");r.style.colorScheme="dark";}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`dark h-full antialiased ${inter.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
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
