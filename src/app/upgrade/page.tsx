import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { UpgradePlans } from "@/components/billing/upgrade-plans";
import { getBillingUser } from "@/lib/db/billing";
import { parseBillingPeriod } from "@/lib/homepage";
import { BILLING_SETTINGS_PATH } from "@/lib/upgrade-toast";

interface UpgradePageProps {
  searchParams: Promise<{ period?: string | string[] }>;
}

export default async function UpgradePage({ searchParams }: UpgradePageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/upgrade");

  const [{ period }, billingUser] = await Promise.all([searchParams, getBillingUser(session.user.id)]);
  if (!billingUser) redirect("/sign-in");
  if (billingUser.isPro) redirect(BILLING_SETTINGS_PATH);

  return (
    <div className="max-w-3xl mx-auto py-4 sm:py-8">
      <div className="mb-8 text-center">
        <h1 className="text-2xl sm:text-3xl font-bold">Upgrade to DevStash Pro</h1>
        <p className="mt-2 text-sm text-muted-foreground text-balance">
          Unlimited items and collections, AI features, file uploads, and more.
        </p>
      </div>
      <UpgradePlans defaultPeriod={parseBillingPeriod(period)} />
    </div>
  );
}
