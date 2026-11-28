import { prisma } from "@/lib/prisma";

export const FREE_ITEM_LIMIT = 50;
export const FREE_COLLECTION_LIMIT = 3;

export const ITEM_LIMIT_ERROR = `Free plan is limited to ${FREE_ITEM_LIMIT} items. Upgrade to Pro for unlimited items.`;
export const COLLECTION_LIMIT_ERROR = `Free plan is limited to ${FREE_COLLECTION_LIMIT} collections. Upgrade to Pro for unlimited collections.`;

export interface UsageStat {
  used: number;
  /** `null` means unlimited (Pro). */
  limit: number | null;
  atLimit: boolean;
}

export interface UsageSummary {
  items: UsageStat;
  collections: UsageStat;
}

export function isUnderLimit(count: number, limit: number, isPro: boolean): boolean {
  return isPro || count < limit;
}

function toUsageStat(used: number, limit: number, isPro: boolean): UsageStat {
  return { used, limit: isPro ? null : limit, atLimit: !isUnderLimit(used, limit, isPro) };
}

export function getUsageSummary({
  itemCount,
  collectionCount,
  isPro,
}: {
  itemCount: number;
  collectionCount: number;
  isPro: boolean;
}): UsageSummary {
  return {
    items: toUsageStat(itemCount, FREE_ITEM_LIMIT, isPro),
    collections: toUsageStat(collectionCount, FREE_COLLECTION_LIMIT, isPro),
  };
}

/** Soft limit: over-limit users keep their data, only new creates are blocked. */
export async function canCreateItem(userId: string, isPro: boolean): Promise<boolean> {
  if (isPro) return true;
  const count = await prisma.item.count({ where: { userId } });
  return isUnderLimit(count, FREE_ITEM_LIMIT, false);
}

export async function canCreateCollection(userId: string, isPro: boolean): Promise<boolean> {
  if (isPro) return true;
  const count = await prisma.collection.count({ where: { userId } });
  return isUnderLimit(count, FREE_COLLECTION_LIMIT, false);
}
