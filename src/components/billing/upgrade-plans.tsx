"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createCheckoutSession } from "@/actions/billing";
import { BillingPeriodToggle } from "@/components/billing/billing-period-toggle";
import { Checklist } from "@/components/homepage/checklist";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PRICING_PLANS, type BillingPeriod, type PricingPlan } from "@/lib/homepage";
import { cn } from "@/lib/utils";

interface UpgradePlansProps {
  defaultPeriod: BillingPeriod;
}

const BUTTON_CLASS = "w-full min-h-11 sm:min-h-9";

function PlanCard({ plan, period, action }: { plan: PricingPlan; period: BillingPeriod; action: React.ReactNode }) {
  const price = plan.prices[period];
  return (
    <article
      className={cn(
        "relative flex flex-col rounded-2xl border bg-card p-6 sm:p-8",
        plan.featured ? "border-violet-500/60 shadow-xl shadow-violet-600/10" : "border-border"
      )}
    >
      {plan.featured && (
        <Badge className="absolute -top-2.5 left-1/2 -translate-x-1/2 bg-violet-600 text-white">Recommended</Badge>
      )}
      <h2 className="text-lg font-semibold">{plan.name}</h2>
      <p className="mt-4 flex items-baseline gap-1">
        <span className="text-4xl font-bold">{price.amount}</span>
        <span className="text-muted-foreground">{price.period}</span>
      </p>
      <p className="mt-2 mb-6 text-sm text-muted-foreground">{price.note}</p>
      <div className="mb-8 flex-1">
        <Checklist items={plan.features} />
      </div>
      {action}
    </article>
  );
}

/** Free vs Pro plan cards with a billing period toggle; the Pro card starts Stripe Checkout. */
export function UpgradePlans({ defaultPeriod }: UpgradePlansProps) {
  const [period, setPeriod] = useState<BillingPeriod>(defaultPeriod);
  const [isPending, startTransition] = useTransition();

  function upgrade() {
    startTransition(async () => {
      const result = await createCheckoutSession(period);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      window.location.assign(result.data.url);
    });
  }

  return (
    <>
      <BillingPeriodToggle value={period} onChange={setPeriod} className="mx-auto mb-10 bg-card" />

      <div className="grid gap-6 md:grid-cols-2">
        {PRICING_PLANS.map((plan) => {
          const price = plan.prices[period];
          return (
            <PlanCard
              key={plan.id}
              plan={plan}
              period={period}
              action={
                plan.id === "pro" ? (
                  <Button
                    className={cn(BUTTON_CLASS, "bg-violet-600 text-white hover:bg-violet-500")}
                    disabled={isPending}
                    onClick={upgrade}
                  >
                    {isPending ? "Redirecting…" : `Upgrade to Pro · ${price.amount}${price.period}`}
                  </Button>
                ) : (
                  <Button variant="outline" className={BUTTON_CLASS} disabled>
                    Current plan
                  </Button>
                )
              }
            />
          );
        })}
      </div>
    </>
  );
}
