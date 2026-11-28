import Stripe from "stripe";

export type BillingInterval = "monthly" | "yearly";

let client: Stripe | null = null;

/** Lazily created so a missing key doesn't crash builds or unrelated pages. Uses the SDK's default API version. */
export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  client ??= new Stripe(key);
  return client;
}

export function getPriceId(interval: BillingInterval): string {
  const priceId =
    interval === "yearly" ? process.env.STRIPE_PRICE_ID_YEARLY : process.env.STRIPE_PRICE_ID_MONTHLY;
  if (!priceId) throw new Error(`Stripe price for ${interval} billing is not configured`);
  return priceId;
}

/** App origin for Checkout and Portal redirects. Never derived from request headers. */
export function getAppUrl(): string {
  const url =
    process.env.AUTH_URL || (process.env.NODE_ENV !== "production" ? "http://localhost:3000" : undefined);
  if (!url) throw new Error("AUTH_URL is not set");
  return url.replace(/\/+$/, "");
}

const PRO_STATUSES: ReadonlySet<string> = new Set(["active", "trialing", "past_due"]);

/** Whether a subscription in this status should grant Pro. */
export function isActiveSubscriptionStatus(status: Stripe.Subscription.Status): boolean {
  return PRO_STATUSES.has(status);
}
