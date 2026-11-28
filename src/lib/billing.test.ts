import { beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { handleStripeEvent, syncSubscription, syncSubscriptionById } from "@/lib/billing";
import { findUserIdForCustomer, updateSubscriptionState } from "@/lib/db/billing";
import { getStripe } from "@/lib/stripe";

vi.mock("@/lib/db/billing", () => ({
  findUserIdForCustomer: vi.fn(),
  updateSubscriptionState: vi.fn(),
}));
vi.mock("@/lib/stripe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stripe")>()),
  getStripe: vi.fn(),
}));

const mockFindUserId = vi.mocked(findUserIdForCustomer);
const mockUpdateState = vi.mocked(updateSubscriptionState);
const mockRetrieve = vi.fn();

function buildSubscription(overrides: Partial<Stripe.Subscription> = {}): Stripe.Subscription {
  return {
    id: "sub_123",
    customer: "cus_123",
    status: "active",
    metadata: { userId: "user-1" },
    ...overrides,
  } as Stripe.Subscription;
}

function buildEvent(type: string, object: object): Stripe.Event {
  return { id: "evt_1", type, data: { object } } as unknown as Stripe.Event;
}

beforeEach(() => {
  mockFindUserId.mockResolvedValue("user-1");
  mockRetrieve.mockReset();
  vi.mocked(getStripe).mockReturnValue({ subscriptions: { retrieve: mockRetrieve } } as never);
});

describe("syncSubscription", () => {
  it.each(["active", "trialing", "past_due"] as const)("grants Pro for %s subscriptions", async (status) => {
    const result = await syncSubscription(buildSubscription({ status }));

    expect(result).toEqual({ userId: "user-1", isPro: true });
    expect(mockUpdateState).toHaveBeenCalledWith("user-1", {
      stripeCustomerId: "cus_123",
      stripeSubscriptionId: "sub_123",
      isPro: true,
    });
  });

  it.each(["canceled", "incomplete_expired"] as const)("removes Pro and clears the id when %s", async (status) => {
    const result = await syncSubscription(buildSubscription({ status }));

    expect(result).toEqual({ userId: "user-1", isPro: false });
    expect(mockUpdateState).toHaveBeenCalledWith("user-1", {
      stripeCustomerId: "cus_123",
      stripeSubscriptionId: null,
      isPro: false,
    });
  });

  it("keeps the subscription id for a non-Pro status that hasn't ended", async () => {
    await syncSubscription(buildSubscription({ status: "unpaid" }));
    expect(mockUpdateState).toHaveBeenCalledWith("user-1", {
      stripeCustomerId: "cus_123",
      stripeSubscriptionId: "sub_123",
      isPro: false,
    });
  });

  it("looks the user up by customer with the metadata user id as fallback", async () => {
    await syncSubscription(buildSubscription({ customer: { id: "cus_obj" } as Stripe.Customer }));
    expect(mockFindUserId).toHaveBeenCalledWith("cus_obj", "user-1");
  });

  it("does nothing when no user matches", async () => {
    mockFindUserId.mockResolvedValue(null);

    const result = await syncSubscription(buildSubscription());

    expect(result).toBeNull();
    expect(mockUpdateState).not.toHaveBeenCalled();
  });
});

describe("syncSubscriptionById", () => {
  it("retrieves the subscription from Stripe and syncs it", async () => {
    mockRetrieve.mockResolvedValue(buildSubscription());

    await expect(syncSubscriptionById("sub_123")).resolves.toEqual({ userId: "user-1", isPro: true });
    expect(mockRetrieve).toHaveBeenCalledWith("sub_123");
  });
});

describe("handleStripeEvent", () => {
  it("ignores unhandled events", async () => {
    await handleStripeEvent(buildEvent("invoice.paid", { id: "in_1" }));
    expect(mockRetrieve).not.toHaveBeenCalled();
  });

  it("skips checkouts that aren't subscriptions", async () => {
    await handleStripeEvent(buildEvent("checkout.session.completed", { mode: "payment", subscription: null }));
    expect(mockRetrieve).not.toHaveBeenCalled();
  });

  it("re-fetches the subscription for a completed subscription checkout", async () => {
    mockRetrieve.mockResolvedValue(buildSubscription());

    await handleStripeEvent(
      buildEvent("checkout.session.completed", { mode: "subscription", subscription: "sub_123" })
    );

    expect(mockRetrieve).toHaveBeenCalledWith("sub_123");
    expect(mockUpdateState).toHaveBeenCalled();
  });

  it("re-fetches instead of trusting a stale subscription payload", async () => {
    mockRetrieve.mockResolvedValue(buildSubscription({ status: "canceled" }));

    await handleStripeEvent(
      buildEvent("customer.subscription.updated", buildSubscription({ status: "active" }))
    );

    expect(mockRetrieve).toHaveBeenCalledWith("sub_123");
    expect(mockUpdateState).toHaveBeenCalledWith("user-1", expect.objectContaining({ isPro: false }));
  });

  it("propagates errors so the webhook returns 500", async () => {
    mockRetrieve.mockRejectedValue(new Error("Stripe is down"));
    await expect(
      handleStripeEvent(buildEvent("customer.subscription.deleted", buildSubscription()))
    ).rejects.toThrow("Stripe is down");
  });
});
