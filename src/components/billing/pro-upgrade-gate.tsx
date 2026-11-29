import Link from "next/link";
import { Check, Lock } from "lucide-react";
import { ProUpgradeButton } from "@/components/billing/pro-upgrade-button";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { PRICING_PLANS } from "@/lib/homepage";
import { TypeIcon } from "@/lib/icon-map";
import { BILLING_SETTINGS_PATH } from "@/lib/upgrade-toast";
import { cn } from "@/lib/utils";

interface ProUpgradeGateProps {
  /** Plural label shown in the copy, e.g. "files". */
  title: string;
  icon: string | null;
  color: string | null;
}

const PRO_PLAN = PRICING_PLANS.find((plan) => plan.id === "pro")!;

/** Shown in place of a Pro-only page for free users. */
export function ProUpgradeGate({ title, icon, color }: ProUpgradeGateProps) {
  const { monthly, yearly } = PRO_PLAN.prices;

  return (
    <div className="max-w-lg mx-auto py-8 sm:py-12">
      <div className="rounded-xl border border-border bg-card p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="relative h-12 w-12 shrink-0 rounded-md flex items-center justify-center bg-muted">
            <TypeIcon name={icon} className="h-6 w-6" style={{ color: color ?? undefined }} />
            <span className="absolute -bottom-1 -right-1 rounded-full bg-violet-600 p-1">
              <Lock className="h-3 w-3 text-white" aria-hidden />
            </span>
          </div>
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-xl font-bold">
              <span className="capitalize">{title}</span>
              <Badge className="bg-violet-600 text-white">Pro</Badge>
            </h1>
            <p className="text-sm text-muted-foreground">
              Storing {title} is part of DevStash Pro.
            </p>
          </div>
        </div>

        <div>
          <p className="text-3xl font-bold">
            {monthly.amount}
            <span className="text-base font-normal text-muted-foreground">{monthly.period}</span>
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            or {yearly.amount}
            {yearly.period}. {yearly.note}
          </p>
        </div>

        <ul className="space-y-2">
          {PRO_PLAN.features.map((feature) => (
            <li key={feature} className="flex items-center gap-2 text-sm">
              <Check className="h-4 w-4 shrink-0 text-violet-400" aria-hidden />
              {feature}
            </li>
          ))}
        </ul>

        <div className="flex flex-col sm:flex-row gap-2">
          <ProUpgradeButton
            label={`Upgrade to Pro · ${monthly.amount}${monthly.period}`}
            className="sm:flex-1"
          />
          <Link
            href="/dashboard"
            className={cn(buttonVariants({ variant: "outline" }), "min-h-11 sm:min-h-9")}
          >
            Back to dashboard
          </Link>
        </div>

        <p className="text-xs text-muted-foreground">
          Prefer yearly billing?{" "}
          <Link href={BILLING_SETTINGS_PATH} className="underline hover:text-foreground">
            Choose a plan in Settings
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
