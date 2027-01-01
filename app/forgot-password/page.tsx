import type { Metadata } from "next";
import { ForgotPasswordClient } from "@/components/auth/ForgotPasswordClient";

export const metadata: Metadata = {
  title: "Forgot Password",
  description: "Request a single-use password reset link for your AetherCode account.",
};

export default function ForgotPasswordPage() {
  return <ForgotPasswordClient />;
}
