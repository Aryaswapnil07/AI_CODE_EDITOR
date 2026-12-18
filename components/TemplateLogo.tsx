"use client";

import React from "react";

interface TemplateLogoProps {
  templateId: string;
  size?: "sm" | "md";
}

export function TemplateLogo({ templateId, size = "md" }: TemplateLogoProps) {
  const iconClass = size === "sm" ? "size-4" : "size-5";

  switch (templateId) {
    case "nextjs":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={iconClass}
        >
          <circle
            cx="12"
            cy="12"
            r="9.5"
            fill="currentColor"
            className="text-foreground"
          />
          <path
            d="M8.5 16V8.2l8 9.8M15.5 8v5.5"
            stroke="#FF6B00"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "react-vite":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={`${iconClass} text-[var(--accent-orange-ink)]`}
        >
          <circle cx="12" cy="12" r="2.1" fill="currentColor" />
          <ellipse
            cx="12"
            cy="12"
            rx="9.5"
            ry="3.8"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <ellipse
            cx="12"
            cy="12"
            rx="9.5"
            ry="3.8"
            stroke="currentColor"
            strokeWidth="1.5"
            transform="rotate(60 12 12)"
          />
          <ellipse
            cx="12"
            cy="12"
            rx="9.5"
            ry="3.8"
            stroke="currentColor"
            strokeWidth="1.5"
            transform="rotate(120 12 12)"
          />
        </svg>
      );

    case "typescript-vite":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={iconClass}
        >
          <rect
            x="2.5"
            y="2.5"
            width="19"
            height="19"
            rx="4"
            fill="currentColor"
            className="text-foreground"
          />
          <text
            x="12.5"
            y="16.2"
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="800"
            fontFamily="ui-monospace, monospace"
            className="fill-background"
          >
            TS
          </text>
        </svg>
      );

    case "javascript":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={iconClass}
        >
          <rect
            x="2.5"
            y="2.5"
            width="19"
            height="19"
            rx="4"
            fill="#FF6B00"
          />
          <text
            x="13"
            y="16.5"
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="800"
            fontFamily="ui-monospace, monospace"
            fill="#050505"
          >
            JS
          </text>
        </svg>
      );

    case "node-http":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={`${iconClass} text-[var(--accent-orange-ink)]`}
        >
          <polygon
            points="12,2.4 20.5,7.2 20.5,16.8 12,21.6 3.5,16.8 3.5,7.2"
            stroke="currentColor"
            strokeWidth="1.6"
            fill="currentColor"
            fillOpacity="0.12"
          />
          <text
            x="12"
            y="15.4"
            textAnchor="middle"
            fontSize="9"
            fontWeight="800"
            fontFamily="ui-monospace, monospace"
            fill="currentColor"
          >
            N
          </text>
        </svg>
      );

    case "python":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={iconClass}
        >
          <path
            d="M11.9 3C8.9 3 9.1 4.3 9.1 4.3v1.9h3v.6H7.2S4.5 6.5 4.5 10.1c0 3.6 2.3 3.5 2.3 3.5h1.4v-1.7s-.1-2.3 2.2-2.3h3.9s2.1 0 2.1-2.1V4.9S16.7 3 11.9 3Zm-1.5 1.3a.65.65 0 1 1 0 1.3.65.65 0 0 1 0-1.3Z"
            fill="#FF6B00"
          />
          <path
            d="M12.1 21c3 0 2.8-1.3 2.8-1.3v-1.9h-3v-.6h4.9s2.7.3 2.7-3.3c0-3.6-2.3-3.5-2.3-3.5h-1.4v1.7s.1 2.3-2.2 2.3H9.7s-2.1 0-2.1 2.1v2.6S7.3 21 12.1 21Zm1.5-1.3a.65.65 0 1 1 0-1.3.65.65 0 0 1 0 1.3Z"
            fill="currentColor"
            className="text-foreground"
          />
        </svg>
      );

    case "java":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={iconClass}
        >
          <path
            d="M9.5 4.2c1.2 1.1-.8 2 .3 3.1M13.5 3.5c1.4 1.3-.9 2.3.4 3.6"
            stroke="#FF6B00"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M6.5 10.5h9.5v4.2a4.2 4.2 0 0 1-4.2 4.2h-1.1a4.2 4.2 0 0 1-4.2-4.2v-4.2Z"
            stroke="currentColor"
            strokeWidth="1.6"
            className="text-foreground"
          />
          <path
            d="M16 11.5h1.6a1.9 1.9 0 0 1 0 3.8H16"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            className="text-foreground"
          />
          <path
            d="M5.5 21h12"
            stroke="#FF6B00"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );

    case "c":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={iconClass}
        >
          <polygon
            points="12,2.4 20.5,7.2 20.5,16.8 12,21.6 3.5,16.8 3.5,7.2"
            fill="currentColor"
            className="text-foreground"
          />
          <text
            x="12"
            y="15.8"
            textAnchor="middle"
            fontSize="11"
            fontWeight="800"
            fontFamily="ui-monospace, monospace"
            fill="#FF6B00"
          >
            C
          </text>
        </svg>
      );

    default:
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={`${iconClass} text-[var(--accent-orange-ink)]`}
        >
          <rect
            x="3"
            y="3"
            width="18"
            height="18"
            rx="4"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <path
            d="M9.5 9 6.5 12l3 3M14.5 9l3 3-3 3"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}
