"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Zap } from "lucide-react";
import type { AccountTier } from "@/lib/auth/workspace-user";

type QuotaInfo = {
  accountTier: AccountTier;
  hasQuota: boolean;
  monthlyLimit?: number;
  currentCount?: number;
  remaining?: number;
  isExceeded?: boolean;
};

/**
 * QuotaCounter displays the current month's AI run usage for free-tier users.
 * Shows a progress bar and count in the sidebar.
 */
export function QuotaCounter({
  accountTier,
  collapsed = false,
}: {
  accountTier: AccountTier;
  collapsed?: boolean;
}) {
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Skip fetching for standard (paid) tier users
    if (accountTier !== "free") {
      setQuota({ accountTier: accountTier ?? "standard", hasQuota: false });
      setLoading(false);
      return;
    }

    async function fetchQuota() {
      try {
        const res = await fetch("/api/user/quota");
        if (res.ok) {
          const data = await res.json();
          setQuota(data);
        }
      } catch {
        // Silently fail - quota display is non-critical
      } finally {
        setLoading(false);
      }
    }

    fetchQuota();

    // Refresh quota every 60 seconds while the component is mounted
    const interval = setInterval(fetchQuota, 60000);
    return () => clearInterval(interval);
  }, [accountTier]);

  // Don't render anything for non-free tiers or while loading
  if (loading || !quota?.hasQuota) {
    return null;
  }

  const { monthlyLimit = 0, currentCount = 0, isExceeded } = quota;
  const percentage = monthlyLimit > 0 ? (currentCount / monthlyLimit) * 100 : 0;
  const cappedPercentage = Math.min(percentage, 100);

  return (
    <div
      className={cn(
        "px-3 py-2 border-t border-[var(--border)]",
        collapsed && "px-2"
      )}
    >
      {collapsed ? (
        // Collapsed view: just an icon with tooltip
        <div
          className="flex items-center justify-center"
          title={`AI runs: ${currentCount}/${monthlyLimit}`}
        >
          <div
            className={cn(
              "size-8 rounded-full flex items-center justify-center text-xs font-medium",
              isExceeded
                ? "bg-red-100 text-red-700"
                : percentage >= 80
                  ? "bg-amber-100 text-amber-700"
                  : "bg-blue-100 text-blue-700"
            )}
          >
            <Zap className="size-4" />
          </div>
        </div>
      ) : (
        // Expanded view: progress bar with label
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[var(--muted-foreground)] flex items-center gap-1">
              <Zap className="size-3" />
              AI runs
            </span>
            <span
              className={cn(
                "font-medium",
                isExceeded
                  ? "text-red-600"
                  : percentage >= 80
                    ? "text-amber-600"
                    : "text-[var(--foreground)]"
              )}
            >
              {currentCount}/{monthlyLimit}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[var(--secondary)] overflow-hidden">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-300",
                isExceeded
                  ? "bg-red-500"
                  : percentage >= 80
                    ? "bg-amber-500"
                    : "bg-blue-500"
              )}
              style={{ width: `${cappedPercentage}%` }}
            />
          </div>
          {isExceeded && (
            <div className="space-y-1">
              <p className="text-[10px] text-red-600">
                Monthly limit reached.
              </p>
              <a
                href="https://calendly.com/andrei-health/demo"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[10px] text-blue-600 hover:text-blue-800 underline"
              >
                Book a call for more AI runs →
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
