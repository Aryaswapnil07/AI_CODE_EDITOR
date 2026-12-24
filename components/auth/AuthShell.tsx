"use client";

import React from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowLeft, Code2, Fingerprint, ShieldCheck, Terminal } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";

export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-dvh bg-background text-foreground">
      <header className="border-b border-border bg-card/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="flex items-center gap-2 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              Dashboard
            </Link>
            <div className="flex items-center gap-2">
              <div className="flex size-7 items-center justify-center rounded-md bg-[var(--accent-orange)] text-white">
                <Code2 className="size-4" />
              </div>
              <span className="text-sm font-semibold tracking-tight">
                AetherCode
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle compact />
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:items-start">
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="space-y-6 lg:col-span-5 lg:pt-4"
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-[#FF6B00]/35 bg-[var(--accent-orange-soft)] px-3 py-1 text-xs font-medium text-[var(--accent-orange-ink)]">
            <ShieldCheck className="size-3.5" />
            Zero-Trust Developer Identity
          </div>
          <div className="space-y-2">
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
              {title}
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {subtitle}
            </p>
          </div>
          <div className="space-y-3 pt-2 text-xs text-muted-foreground">
            <div className="flex items-start gap-3 rounded-lg border border-border bg-card/60 p-3">
              <Fingerprint className="mt-0.5 size-4 shrink-0 text-[var(--accent-orange)]" />
              <div>
                <p className="font-medium text-foreground">
                  Passkeys, TOTP 2FA & Session Rotation
                </p>
                <p>
                  Cryptographic WebAuthn credentials, encrypted authenticator
                  secrets, recovery codes, and per-device session revocation.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-lg border border-border bg-card/60 p-3">
              <Terminal className="mt-0.5 size-4 shrink-0 text-[var(--accent-orange)]" />
              <div>
                <p className="font-medium text-foreground">
                  Synced IDE & AI Preferences
                </p>
                <p>
                  Editor fonts, themes, templates, and AI model preferences stay
                  persistently tied to your developer profile.
                </p>
              </div>
            </div>
          </div>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.05 }}
          className="lg:col-span-7"
        >
          {children}
        </motion.section>
      </main>
    </div>
  );
}
