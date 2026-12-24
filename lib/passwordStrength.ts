export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: "Very Weak" | "Weak" | "Fair" | "Strong" | "Very Strong";
  valid: boolean;
  feedback: string[];
}

const COMMON_WEAK_PASSWORDS = new Set([
  "password",
  "password123",
  "12345678",
  "123456789",
  "qwerty123",
  "admin123",
  "letmein1",
  "welcome1",
  "changeme",
  "iloveyou",
]);

const RESERVED_USERNAMES = new Set([
  "admin",
  "api",
  "auth",
  "billing",
  "dashboard",
  "forgot-password",
  "ide",
  "login",
  "logout",
  "onboarding",
  "profile",
  "register",
  "reset-password",
  "settings",
  "support",
  "system",
  "two-factor",
  "verify-email",
]);

export function evaluatePasswordStrength(
  password: string,
  email?: string
): PasswordStrengthResult {
  const feedback: string[] = [];
  if (password.length < 8) {
    feedback.push("Use at least 8 characters");
  }
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^a-zA-Z0-9]/.test(password);

  if (!hasLower) feedback.push("Add a lowercase letter");
  if (!hasUpper) feedback.push("Add an uppercase letter");
  if (!hasDigit) feedback.push("Add a number");
  if (!hasSymbol) feedback.push("Add a symbol (e.g. !@#$%)");

  const lowerPass = password.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lowerPass)) {
    feedback.push("Avoid commonly leaked passwords");
  }
  if (email) {
    const localPart = email.split("@")[0]?.toLowerCase() ?? "";
    if (localPart.length >= 3 && lowerPass.includes(localPart)) {
      feedback.push("Do not include your email address");
    }
  }

  let raw = 0;
  if (password.length >= 8) raw++;
  if (password.length >= 12) raw++;
  if (hasLower && hasUpper) raw++;
  if (hasDigit) raw++;
  if (hasSymbol) raw++;
  if (COMMON_WEAK_PASSWORDS.has(lowerPass)) raw = Math.min(raw, 1);

  const clamped = Math.max(0, Math.min(4, raw - 1)) as 0 | 1 | 2 | 3 | 4;
  const labels: Record<0 | 1 | 2 | 3 | 4, PasswordStrengthResult["label"]> = {
    0: "Very Weak",
    1: "Weak",
    2: "Fair",
    3: "Strong",
    4: "Very Strong",
  };

  const valid =
    password.length >= 8 &&
    password.length <= 128 &&
    hasLower &&
    hasUpper &&
    hasDigit &&
    !COMMON_WEAK_PASSWORDS.has(lowerPass);

  return {
    score: clamped,
    label: labels[clamped],
    valid,
    feedback,
  };
}

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 30);
}

export function validateUsername(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = normalizeUsername(raw);
  if (normalized !== raw.trim().toLowerCase()) {
    return {
      valid: false,
      normalized,
      error: "Username may only contain letters, numbers, hyphens, and underscores.",
    };
  }
  if (normalized.length < 3 || normalized.length > 30) {
    return {
      valid: false,
      normalized,
      error: "Username must be between 3 and 30 characters.",
    };
  }
  if (!/^[a-z0-9](?:[a-z0-9_-]{1,28}[a-z0-9])$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: "Username must start and end with a letter or number.",
    };
  }
  if (RESERVED_USERNAMES.has(normalized)) {
    return {
      valid: false,
      normalized,
      error: "That username is reserved.",
    };
  }
  return { valid: true, normalized };
}
