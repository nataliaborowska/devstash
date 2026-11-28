import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  COLLECTION_LIMIT_ERROR,
  FREE_COLLECTION_LIMIT,
  FREE_ITEM_LIMIT,
  ITEM_LIMIT_ERROR,
  canCreateCollection,
  canCreateItem,
  getUsageSummary,
  isUnderLimit,
} from "@/lib/usage-limits";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    item: { count: vi.fn() },
    collection: { count: vi.fn() },
  },
}));

const mockItemCount = vi.mocked(prisma.item.count);
const mockCollectionCount = vi.mocked(prisma.collection.count);

beforeEach(() => {
  mockItemCount.mockReset();
  mockCollectionCount.mockReset();
});

describe("constants", () => {
  it("match the project spec", () => {
    expect(FREE_ITEM_LIMIT).toBe(50);
    expect(FREE_COLLECTION_LIMIT).toBe(3);
  });

  it("mention the limit in the error messages", () => {
    expect(ITEM_LIMIT_ERROR).toContain("50 items");
    expect(COLLECTION_LIMIT_ERROR).toContain("3 collections");
  });
});

describe("isUnderLimit", () => {
  it("allows counts below the limit", () => {
    expect(isUnderLimit(49, 50, false)).toBe(true);
  });

  it("blocks counts at or above the limit", () => {
    expect(isUnderLimit(50, 50, false)).toBe(false);
    expect(isUnderLimit(75, 50, false)).toBe(false);
  });

  it("always allows Pro users", () => {
    expect(isUnderLimit(50, 50, true)).toBe(true);
    expect(isUnderLimit(1000, 50, true)).toBe(true);
  });
});

describe("canCreateItem", () => {
  it.each([
    [49, true],
    [50, false],
    [75, false],
  ])("with %i items returns %s", async (count, expected) => {
    mockItemCount.mockResolvedValue(count);

    await expect(canCreateItem("user-1", false)).resolves.toBe(expected);
  });

  it("counts only the given user's items", async () => {
    mockItemCount.mockResolvedValue(0);

    await canCreateItem("user-1", false);

    expect(mockItemCount).toHaveBeenCalledWith({ where: { userId: "user-1" } });
  });

  it("allows Pro users without querying", async () => {
    await expect(canCreateItem("user-1", true)).resolves.toBe(true);
    expect(mockItemCount).not.toHaveBeenCalled();
  });
});

describe("canCreateCollection", () => {
  it.each([
    [2, true],
    [3, false],
    [5, false],
  ])("with %i collections returns %s", async (count, expected) => {
    mockCollectionCount.mockResolvedValue(count);

    await expect(canCreateCollection("user-1", false)).resolves.toBe(expected);
  });

  it("counts only the given user's collections", async () => {
    mockCollectionCount.mockResolvedValue(0);

    await canCreateCollection("user-1", false);

    expect(mockCollectionCount).toHaveBeenCalledWith({ where: { userId: "user-1" } });
  });

  it("allows Pro users without querying", async () => {
    await expect(canCreateCollection("user-1", true)).resolves.toBe(true);
    expect(mockCollectionCount).not.toHaveBeenCalled();
  });
});

describe("getUsageSummary", () => {
  it("reports a free user under the limits", () => {
    expect(getUsageSummary({ itemCount: 10, collectionCount: 2, isPro: false })).toEqual({
      items: { used: 10, limit: 50, atLimit: false },
      collections: { used: 2, limit: 3, atLimit: false },
    });
  });

  it("flags a free user at the limits", () => {
    const summary = getUsageSummary({ itemCount: 50, collectionCount: 3, isPro: false });

    expect(summary.items.atLimit).toBe(true);
    expect(summary.collections.atLimit).toBe(true);
  });

  it("flags a free user over the limits", () => {
    expect(getUsageSummary({ itemCount: 75, collectionCount: 5, isPro: false })).toEqual({
      items: { used: 75, limit: 50, atLimit: true },
      collections: { used: 5, limit: 3, atLimit: true },
    });
  });

  it("gives Pro users unlimited usage", () => {
    expect(getUsageSummary({ itemCount: 75, collectionCount: 5, isPro: true })).toEqual({
      items: { used: 75, limit: null, atLimit: false },
      collections: { used: 5, limit: null, atLimit: false },
    });
  });
});
