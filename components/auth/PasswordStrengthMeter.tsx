"use client";

import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { evaluatePasswordStrength } from "@/lib/passwordStrength";

export function PasswordInput({
  id,
  value,
  onChange,
  placeholder = "Enter password",
  autoComplete,
  required,
}: {
  id?: string;
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  autoComplete?: string;
  required?: boolean;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <Input
        id={id}
        type={visible ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required={required}
        className="pr-9"
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Hide password" : "Show password"}
        className="absolute inset-y-0 right-2 flex items-center text-muted-foreground transition-colors hover:text-foreground"
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

export function PasswordStrengthMeter({
  password,
  email,
}: {
  password: string;
  email?: string;
}) {
  if (!password) return null;
  const res = evaluatePasswordStrength(password, email);
  const barColors = [
    "bg-destructive",
    "bg-destructive",
    "bg-amber-500",
    "bg-[var(--accent-orange)]",
    "bg-emerald-500",
  ];

  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-muted-foreground">Password strength</span>
        <span
          className={
            res.valid
              ? "font-medium text-emerald-500"
              : "font-medium text-[var(--accent-orange-ink)]"
          }
        >
          {res.label}
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className={`h-1 rounded-full transition-colors ${
              idx < Math.max(1, res.score) ? barColors[res.score] : "bg-muted"
            }`}
          />
        ))}
      </div>
      {res.feedback.length > 0 && (
        <p className="text-[11px] text-muted-foreground">
          {res.feedback[0]}
        </p>
      )}
    </div>
  );
}
