import { prisma } from "@/lib/prisma";

export interface BillingUser {
  id: string;
  email: string;
  name: string | null;
  isPro: boolean;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
}

export interface SubscriptionState {
  stripeCustomerId: string;
  stripeSubscriptionId: string | null;
  isPro: boolean;
}

export function getBillingUser(userId: string): Promise<BillingUser | null> {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      isPro: true,
      stripeCustomerId: true,
      stripeSubscriptionId: true,
    },
  });
}

export async function setStripeCustomerId(userId: string, stripeCustomerId: string): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { stripeCustomerId } });
}

/** Finds the user by Stripe customer, falling back to the user id stored in Stripe metadata. */
export async function findUserIdForCustomer(
  customerId: string,
  metadataUserId?: string
): Promise<string | null> {
  const byCustomer = await prisma.user.findUnique({
    where: { stripeCustomerId: customerId },
    select: { id: true },
  });
  if (byCustomer) return byCustomer.id;
  if (!metadataUserId) return null;

  const byId = await prisma.user.findUnique({ where: { id: metadataUserId }, select: { id: true } });
  return byId?.id ?? null;
}

export async function updateSubscriptionState(userId: string, state: SubscriptionState): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: state });
}
