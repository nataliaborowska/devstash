import { redirect } from "next/navigation";
import { syncCheckoutSession } from "@/actions/billing";
import { auth } from "@/auth";
import { BillingSection, type CheckoutStatus } from "@/components/settings/billing-section";
import { ChangePasswordDialog } from "@/components/settings/change-password-dialog";
import { DeleteAccountDialog } from "@/components/settings/delete-account-dialog";
import { EditorPreferencesForm } from "@/components/settings/editor-preferences-form";
import { getBillingUser } from "@/lib/db/billing";
import { getUserUsageStats } from "@/lib/db/items";
import { getProfileUser } from "@/lib/db/users";
import type { BillingPeriod } from "@/lib/homepage";
import { getUsageSummary } from "@/lib/usage-limits";

interface SettingsPageProps {
  searchParams: Promise<{ checkout?: string; session_id?: string; upgrade?: string }>;
}

function toCheckoutStatus(value: string | undefined): CheckoutStatus {
  return value === "done" || value === "canceled" ? value : null;
}

export default async function SettingsPage({ searchParams }: SettingsPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/settings");

  const { checkout, session_id: checkoutSessionId, upgrade } = await searchParams;

  // Back from Checkout: sync now so Pro shows without waiting for the webhook, then drop the
  // session id from the URL. The jwt callback re-reads isPro on the next request.
  if (checkout === "success" && checkoutSessionId) {
    const result = await syncCheckoutSession(checkoutSessionId);
    if (!result.success) console.error("Checkout sync failed:", result.error);
    redirect("/settings?checkout=done#billing");
  }

  const [user, billingUser, usage] = await Promise.all([
    getProfileUser(session.user.id),
    getBillingUser(session.user.id),
    getUserUsageStats(session.user.id),
  ]);
  if (!user || !billingUser) redirect("/sign-in");

  const defaultInterval: BillingPeriod = upgrade === "yearly" ? "yearly" : "monthly";

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-sm text-muted-foreground mt-1">Manage your editor, plan, and account</p>
      </div>

      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold">Editor Preferences</h2>
          <p className="text-xs text-muted-foreground mt-1">Changes are saved automatically.</p>
        </div>
        <EditorPreferencesForm />
      </section>

      <section id="billing" className="space-y-4 scroll-mt-20">
        <h2 className="text-base font-semibold">Billing</h2>
        <BillingSection
          isPro={billingUser.isPro}
          hasBillingAccount={billingUser.stripeCustomerId !== null}
          usage={getUsageSummary({
            itemCount: usage.totalItems,
            collectionCount: usage.totalCollections,
            isPro: billingUser.isPro,
          })}
          defaultInterval={defaultInterval}
          checkoutStatus={toCheckoutStatus(checkout)}
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-base font-semibold">Account</h2>
        <div className="rounded-lg border border-border bg-card divide-y divide-border">
          {user.hasPassword && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4">
              <div>
                <p className="text-sm font-medium">Password</p>
                <p className="text-xs text-muted-foreground">Change the password you use to sign in.</p>
              </div>
              <ChangePasswordDialog />
            </div>
          )}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4">
            <div>
              <p className="text-sm font-medium">Delete account</p>
              <p className="text-xs text-muted-foreground">
                Permanently remove your account and all of its data.
              </p>
            </div>
            <DeleteAccountDialog />
          </div>
        </div>
      </section>
    </div>
  );
}
