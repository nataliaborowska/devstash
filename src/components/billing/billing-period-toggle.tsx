"use client";

import { BILLING_PERIOD_OPTIONS, type BillingPeriod } from "@/lib/homepage";
import { cn } from "@/lib/utils";

interface BillingPeriodToggleProps {
  value: BillingPeriod;
  onChange: (value: BillingPeriod) => void;
  className?: string;
}

/** Monthly / Yearly segmented control with a "Save 25%" hint on yearly. */
export function BillingPeriodToggle({ value, onChange, className }: BillingPeriodToggleProps) {
  return (
    <div
      role="group"
      aria-label="Billing period"
      className={cn("flex w-fit gap-1 rounded-full border border-border bg-background p-1", className)}
    >
      {BILLING_PERIOD_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "flex min-h-11 items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium transition-colors sm:min-h-0",
            value === option.value ? "bg-violet-600 text-white" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {option.label}
          {option.value === "yearly" && (
            <span className="rounded-full bg-emerald-500/15 px-1.5 text-xs text-emerald-400">Save 25%</span>
          )}
        </button>
      ))}
    </div>
  );
}
