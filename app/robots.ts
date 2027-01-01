import type { MetadataRoute } from "next";

const siteUrl =
  process.env.SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "https://ai-code-editor-rho.vercel.app");

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/login", "/register", "/privacy", "/terms", "/support", "/profile/"],
        disallow: [
          "/api/",
          "/ide/",
          "/settings/",
          "/onboarding",
          "/verify-email",
          "/reset-password",
          "/forgot-password",
          "/two-factor",
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
