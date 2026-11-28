import type Stripe from "stripe";
import { findUserIdForCustomer, updateSubscriptionState } from "@/lib/db/billing";
import { getStripe, isActiveSubscriptionStatus } from "@/lib/stripe";

export const HANDLED_EVENTS: ReadonlySet<string> = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
]);

const ENDED_STATUSES: ReadonlySet<Stripe.Subscription.Status> = new Set(["canceled", "incomplete_expired"]);

export interface SyncResult {
  userId: string;
  isPro: boolean;
}

function toId(value: string | { id: string }): string {
  return typeof value === "string" ? value : value.id;
}

/** Writes the subscription's state to its user. Returns `null` when no user matches. */
export async function syncSubscription(subscription: Stripe.Subscription): Promise<SyncResult | null> {
  const customerId = toId(subscription.customer);
  const userId = await findUserIdForCustomer(customerId, subscription.metadata?.userId);
  if (!userId) return null;

  const isPro = isActiveSubscriptionStatus(subscription.status);
  await updateSubscriptionState(userId, {
    stripeCustomerId: customerId,
    stripeSubscriptionId: ENDED_STATUSES.has(subscription.status) ? null : subscription.id,
    isPro,
  });
  return { userId, isPro };
}

export async function syncSubscriptionById(subscriptionId: string): Promise<SyncResult | null> {
  const subscription = await getStripe().subscriptions.retrieve(subscriptionId);
  return syncSubscription(subscription);
}

/**
 * Re-fetches the subscription instead of trusting the event payload, so repeated or
 * out-of-order deliveries always converge on Stripe's current state.
 */
export async function handleStripeEvent(event: Stripe.Event): Promise<void> {
  if (!HANDLED_EVENTS.has(event.type)) return;

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.mode !== "subscription" || !session.subscription) return;
    await syncSubscriptionById(toId(session.subscription));
    return;
  }

  const subscription = event.data.object as Stripe.Subscription;
  await syncSubscriptionById(subscription.id);
}
