"use client";

import type { ReactNode } from "react";

export function PolicyDocumentLink({
  href,
  children,
  className = "text-[var(--brand-600)] underline underline-offset-2 hover:text-[var(--foreground)]",
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      onClick={(event) => event.stopPropagation()}
    >
      {children}
    </a>
  );
}
