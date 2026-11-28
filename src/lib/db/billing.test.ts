import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  findUserIdForCustomer,
  getBillingUser,
  setStripeCustomerId,
  updateSubscriptionState,
} from "@/lib/db/billing";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

const mockFindUnique = vi.mocked(prisma.user.findUnique);
const mockUpdate = vi.mocked(prisma.user.update);

beforeEach(() => {
  mockFindUnique.mockReset();
  mockUpdate.mockReset();
});

describe("getBillingUser", () => {
  it("selects only the billing fields for the user", async () => {
    const user = {
      id: "user-1",
      email: "a@b.c",
      name: null,
      isPro: false,
      stripeCustomerId: null,
      stripeSubscriptionId: null,
    };
    mockFindUnique.mockResolvedValue(user as never);

    await expect(getBillingUser("user-1")).resolves.toEqual(user);
    expect(mockFindUnique).toHaveBeenCalledWith({
      where: { id: "user-1" },
      select: {
        id: true,
        email: true,
        name: true,
        isPro: true,
        stripeCustomerId: true,
        stripeSubscriptionId: true,
      },
    });
  });
});

describe("setStripeCustomerId", () => {
  it("stores the customer id on the user", async () => {
    await setStripeCustomerId("user-1", "cus_123");

    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { stripeCustomerId: "cus_123" },
    });
  });
});

describe("findUserIdForCustomer", () => {
  it("returns the user matching the Stripe customer", async () => {
    mockFindUnique.mockResolvedValueOnce({ id: "user-1" } as never);

    await expect(findUserIdForCustomer("cus_123", "user-2")).resolves.toBe("user-1");
    expect(mockFindUnique).toHaveBeenCalledTimes(1);
    expect(mockFindUnique).toHaveBeenCalledWith({
      where: { stripeCustomerId: "cus_123" },
      select: { id: true },
    });
  });

  it("falls back to the metadata user id", async () => {
    mockFindUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "user-2" } as never);

    await expect(findUserIdForCustomer("cus_123", "user-2")).resolves.toBe("user-2");
    expect(mockFindUnique).toHaveBeenLastCalledWith({ where: { id: "user-2" }, select: { id: true } });
  });

  it("returns null without a customer match or metadata", async () => {
    mockFindUnique.mockResolvedValueOnce(null);

    await expect(findUserIdForCustomer("cus_123")).resolves.toBeNull();
    expect(mockFindUnique).toHaveBeenCalledTimes(1);
  });

  it("returns null when the metadata user doesn't exist", async () => {
    mockFindUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    await expect(findUserIdForCustomer("cus_123", "missing")).resolves.toBeNull();
  });
});

describe("updateSubscriptionState", () => {
  it("writes the customer, subscription, and Pro flag", async () => {
    const state = { stripeCustomerId: "cus_123", stripeSubscriptionId: "sub_123", isPro: true };

    await updateSubscriptionState("user-1", state);

    expect(mockUpdate).toHaveBeenCalledWith({ where: { id: "user-1" }, data: state });
  });

  it("can clear the subscription", async () => {
    const state = { stripeCustomerId: "cus_123", stripeSubscriptionId: null, isPro: false };

    await updateSubscriptionState("user-1", state);

    expect(mockUpdate).toHaveBeenCalledWith({ where: { id: "user-1" }, data: state });
  });
});
