"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { startProCheckout } from "@/lib/upgrade-toast";
import { cn } from "@/lib/utils";

interface ProUpgradeButtonProps {
  label: string;
  className?: string;
}

/** Starts a monthly Pro Checkout and redirects to Stripe. */
export function ProUpgradeButton({ label, className }: ProUpgradeButtonProps) {
  const [isPending, startTransition] = useTransition();

  return (
    <Button
      className={cn("min-h-11 sm:min-h-9 bg-violet-600 text-white hover:bg-violet-500", className)}
      disabled={isPending}
      onClick={() => startTransition(startProCheckout)}
    >
      {isPending ? "Redirecting…" : label}
    </Button>
  );
}
