"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createCheckoutSession, createPortalSession, type BillingRedirectResult } from "@/actions/billing";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PRICING_PLANS, type BillingPeriod } from "@/lib/homepage";
import { BILLING_SETTINGS_PATH } from "@/lib/upgrade-toast";
import type { UsageStat, UsageSummary } from "@/lib/usage-limits";
import { cn } from "@/lib/utils";

export type CheckoutStatus = "done" | "canceled" | null;

interface BillingSectionProps {
  isPro: boolean;
  hasBillingAccount: boolean;
  /** Computed on the server: usage-limits also holds Prisma queries, so it can't load in the client. */
  usage: UsageSummary;
  defaultInterval: BillingPeriod;
  checkoutStatus: CheckoutStatus;
}

const INTERVAL_OPTIONS: { value: BillingPeriod; label: string }[] = [
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
];

const PRO_PRICES = PRICING_PLANS.find((plan) => plan.id === "pro")!.prices;
const ROW_CLASS = "flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4";
const BUTTON_CLASS = "min-h-11 sm:min-h-0";

function useCheckoutStatusToast(checkoutStatus: CheckoutStatus) {
  const router = useRouter();
  const shown = useRef(false);

  useEffect(() => {
    if (!checkoutStatus || shown.current) return;
    shown.current = true;
    if (checkoutStatus === "done") toast.success("Welcome to Pro!");
    else toast.info("Checkout canceled");
    router.replace(BILLING_SETTINGS_PATH);
  }, [checkoutStatus, router]);
}

function useBillingRedirect() {
  const [isPending, startTransition] = useTransition();

  function redirectTo(action: () => Promise<BillingRedirectResult>) {
    startTransition(async () => {
      const result = await action();
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      window.location.assign(result.data.url);
    });
  }

  return { isPending, redirectTo };
}

function UsageRow({ label, stat }: { label: string; stat: UsageStat }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("font-mono", stat.atLimit ? "font-medium text-amber-400" : "text-foreground")}>
        {stat.used} / {stat.limit}
      </span>
    </div>
  );
}

function IntervalToggle({ value, onChange }: { value: BillingPeriod; onChange: (value: BillingPeriod) => void }) {
  return (
    <div role="group" aria-label="Billing period" className="flex w-fit gap-1 rounded-full border border-border bg-background p-1">
      {INTERVAL_OPTIONS.map((option) => (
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

export function BillingSection({
  isPro,
  hasBillingAccount,
  usage,
  defaultInterval,
  checkoutStatus,
}: BillingSectionProps) {
  const [interval, setBillingInterval] = useState<BillingPeriod>(defaultInterval);
  const { isPending, redirectTo } = useBillingRedirect();
  useCheckoutStatusToast(checkoutStatus);

  if (isPro) {
    return (
      <div className="rounded-lg border border-border bg-card divide-y divide-border">
        <div className={ROW_CLASS}>
          <div>
            <p className="flex items-center gap-2 text-sm font-medium">
              Plan <Badge className="bg-violet-600 text-white">Pro</Badge>
            </p>
            <p className="text-xs text-muted-foreground">Unlimited items and collections.</p>
          </div>
          {hasBillingAccount && (
            <Button
              variant="outline"
              className={BUTTON_CLASS}
              disabled={isPending}
              onClick={() => redirectTo(createPortalSession)}
            >
              {isPending ? "Redirecting…" : "Manage subscription"}
            </Button>
          )}
        </div>
      </div>
    );
  }

  const price = PRO_PRICES[interval];

  return (
    <div className="rounded-lg border border-border bg-card divide-y divide-border">
      <div className="p-4">
        <p className="text-sm font-medium">Free plan</p>
        <p className="text-xs text-muted-foreground">Upgrade for unlimited items, collections, and Pro features.</p>
      </div>
      <UsageRow label="Items" stat={usage.items} />
      <UsageRow label="Collections" stat={usage.collections} />
      <div className={ROW_CLASS}>
        <IntervalToggle value={interval} onChange={setBillingInterval} />
        <Button
          className={cn(BUTTON_CLASS, "bg-violet-600 text-white hover:bg-violet-500")}
          disabled={isPending}
          onClick={() => redirectTo(() => createCheckoutSession(interval))}
        >
          {isPending ? "Redirecting…" : `Upgrade to Pro · ${price.amount}${price.period}`}
        </Button>
      </div>
    </div>
  );
}
