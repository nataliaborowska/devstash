"use server";

import { auth } from "@/auth";
import { syncSubscription } from "@/lib/billing";
import { getBillingUser, setStripeCustomerId, type BillingUser } from "@/lib/db/billing";
import { getAppUrl, getPriceId, getStripe, type BillingInterval } from "@/lib/stripe";
import { billingIntervalSchema, checkoutSessionIdSchema } from "@/lib/validations/billing";

export type BillingRedirectResult =
  | { success: true; data: { url: string } }
  | { success: false; error: string };

export type SyncCheckoutResult =
  | { success: true; data: { isPro: boolean } }
  | { success: false; error: string };

const SIGNED_OUT = "You must be signed in";
const USER_NOT_FOUND = "Account not found";

async function getOrCreateCustomerId(user: BillingUser): Promise<string> {
  if (user.stripeCustomerId) return user.stripeCustomerId;

  // The idempotency key makes a double-clicked Upgrade create a single Customer.
  const customer = await getStripe().customers.create(
    {
      email: user.email,
      name: user.name ?? undefined,
      metadata: { userId: user.id },
    },
    { idempotencyKey: `customer-create-${user.id}` }
  );
  await setStripeCustomerId(user.id, customer.id);
  return customer.id;
}

export async function createCheckoutSession(interval: BillingInterval): Promise<BillingRedirectResult> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: SIGNED_OUT };
  const userId = session.user.id;

  const parsed = billingIntervalSchema.safeParse(interval);
  if (!parsed.success) return { success: false, error: "Invalid billing interval" };

  try {
    const user = await getBillingUser(userId);
    if (!user) return { success: false, error: USER_NOT_FOUND };
    if (user.isPro) return { success: false, error: "You're already on Pro" };

    const customerId = await getOrCreateCustomerId(user);
    const appUrl = getAppUrl();
    const checkout = await getStripe().checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      client_reference_id: userId,
      line_items: [{ price: getPriceId(parsed.data), quantity: 1 }],
      subscription_data: { metadata: { userId } },
      allow_promotion_codes: true,
      success_url: `${appUrl}/settings?checkout=success&session_id={CHECKOUT_SESSION_ID}#billing`,
      cancel_url: `${appUrl}/settings?checkout=canceled#billing`,
    });
    if (!checkout.url) throw new Error("Stripe Checkout session has no URL");

    return { success: true, data: { url: checkout.url } };
  } catch (error) {
    console.error(error);
    return { success: false, error: "Could not start checkout. Please try again." };
  }
}

export async function createPortalSession(): Promise<BillingRedirectResult> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: SIGNED_OUT };

  try {
    const user = await getBillingUser(session.user.id);
    if (!user) return { success: false, error: USER_NOT_FOUND };
    if (!user.stripeCustomerId) return { success: false, error: "No billing account found" };

    const portal = await getStripe().billingPortal.sessions.create({
      customer: user.stripeCustomerId,
      return_url: `${getAppUrl()}/settings#billing`,
    });
    return { success: true, data: { url: portal.url } };
  } catch (error) {
    console.error(error);
    return { success: false, error: "Could not open billing. Please try again." };
  }
}

/** Syncs right after Checkout so Pro shows without waiting for the webhook. */
export async function syncCheckoutSession(sessionId: string): Promise<SyncCheckoutResult> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: SIGNED_OUT };

  const parsed = checkoutSessionIdSchema.safeParse(sessionId);
  if (!parsed.success) return { success: false, error: "Invalid checkout session" };

  try {
    const checkout = await getStripe().checkout.sessions.retrieve(parsed.data, {
      expand: ["subscription"],
    });
    if (checkout.client_reference_id !== session.user.id) {
      return { success: false, error: "Invalid checkout session" };
    }

    const subscription = checkout.subscription;
    if (!subscription || typeof subscription === "string") {
      return { success: false, error: "Checkout has no subscription yet" };
    }

    const result = await syncSubscription(subscription);
    return { success: true, data: { isPro: result?.isPro ?? false } };
  } catch (error) {
    console.error(error);
    return { success: false, error: "Could not confirm your subscription. Please refresh." };
  }
}
