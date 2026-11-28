import { beforeEach, describe, expect, it, vi } from "vitest";
import { auth } from "@/auth";
import { createCheckoutSession, createPortalSession, syncCheckoutSession } from "@/actions/billing";
import { syncSubscription } from "@/lib/billing";
import { getBillingUser, setStripeCustomerId, type BillingUser } from "@/lib/db/billing";
import { getStripe, type BillingInterval } from "@/lib/stripe";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/billing", () => ({ syncSubscription: vi.fn() }));
vi.mock("@/lib/db/billing", () => ({ getBillingUser: vi.fn(), setStripeCustomerId: vi.fn() }));
vi.mock("@/lib/stripe", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stripe")>()),
  getStripe: vi.fn(),
}));

const mockAuth = vi.mocked(auth as unknown as () => Promise<{ user: { id: string } } | null>);
const mockGetBillingUser = vi.mocked(getBillingUser);
const mockSetCustomerId = vi.mocked(setStripeCustomerId);
const mockSyncSubscription = vi.mocked(syncSubscription);

const stripe = {
  customers: { create: vi.fn() },
  checkout: { sessions: { create: vi.fn(), retrieve: vi.fn() } },
  billingPortal: { sessions: { create: vi.fn() } },
};

const freeUser: BillingUser = {
  id: "user-1",
  email: "ada@example.com",
  name: "Ada",
  isPro: false,
  stripeCustomerId: null,
  stripeSubscriptionId: null,
};

beforeEach(() => {
  vi.stubEnv("AUTH_URL", "https://devstash.test/");
  vi.stubEnv("STRIPE_PRICE_ID_MONTHLY", "price_monthly");
  vi.stubEnv("STRIPE_PRICE_ID_YEARLY", "price_yearly");
  mockAuth.mockResolvedValue({ user: { id: "user-1" } });
  mockGetBillingUser.mockResolvedValue(freeUser);
  for (const fn of [
    stripe.customers.create,
    stripe.checkout.sessions.create,
    stripe.checkout.sessions.retrieve,
    stripe.billingPortal.sessions.create,
  ]) {
    fn.mockReset();
  }
  stripe.customers.create.mockResolvedValue({ id: "cus_new" });
  stripe.checkout.sessions.create.mockResolvedValue({ url: "https://checkout.stripe.test/cs_1" });
  stripe.billingPortal.sessions.create.mockResolvedValue({ url: "https://billing.stripe.test/p_1" });
  vi.mocked(getStripe).mockReturnValue(stripe as never);
});

describe("createCheckoutSession", () => {
  it("requires a signed-in user", async () => {
    mockAuth.mockResolvedValue(null);
    await expect(createCheckoutSession("monthly")).resolves.toEqual({
      success: false,
      error: "You must be signed in",
    });
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("rejects an invalid interval", async () => {
    const result = await createCheckoutSession("weekly" as BillingInterval);
    expect(result).toEqual({ success: false, error: "Invalid billing interval" });
    expect(mockGetBillingUser).not.toHaveBeenCalled();
  });

  it("rejects users who are already Pro", async () => {
    mockGetBillingUser.mockResolvedValue({ ...freeUser, isPro: true });
    const result = await createCheckoutSession("monthly");
    expect(result).toEqual({ success: false, error: "You're already on Pro" });
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("creates the Stripe customer once with an idempotency key and saves it", async () => {
    await createCheckoutSession("monthly");

    expect(stripe.customers.create).toHaveBeenCalledWith(
      { email: "ada@example.com", name: "Ada", metadata: { userId: "user-1" } },
      { idempotencyKey: "customer-create-user-1" }
    );
    expect(mockSetCustomerId).toHaveBeenCalledWith("user-1", "cus_new");
    expect(stripe.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ customer: "cus_new" })
    );
  });

  it("reuses an existing Stripe customer", async () => {
    mockGetBillingUser.mockResolvedValue({ ...freeUser, stripeCustomerId: "cus_existing" });

    await createCheckoutSession("yearly");

    expect(stripe.customers.create).not.toHaveBeenCalled();
    expect(mockSetCustomerId).not.toHaveBeenCalled();
    expect(stripe.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: "cus_existing",
        line_items: [{ price: "price_yearly", quantity: 1 }],
      })
    );
  });

  it("builds the subscription checkout with URLs from AUTH_URL", async () => {
    const result = await createCheckoutSession("monthly");

    expect(result).toEqual({ success: true, data: { url: "https://checkout.stripe.test/cs_1" } });
    expect(stripe.checkout.sessions.create).toHaveBeenCalledWith({
      mode: "subscription",
      customer: "cus_new",
      client_reference_id: "user-1",
      line_items: [{ price: "price_monthly", quantity: 1 }],
      subscription_data: { metadata: { userId: "user-1" } },
      allow_promotion_codes: true,
      success_url:
        "https://devstash.test/settings?checkout=success&session_id={CHECKOUT_SESSION_ID}#billing",
      cancel_url: "https://devstash.test/settings?checkout=canceled#billing",
    });
  });

  it("returns a friendly error when Stripe fails", async () => {
    stripe.checkout.sessions.create.mockRejectedValue(new Error("card_declined"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await createCheckoutSession("monthly");

    expect(result).toEqual({ success: false, error: "Could not start checkout. Please try again." });
  });
});

describe("createPortalSession", () => {
  it("requires a signed-in user", async () => {
    mockAuth.mockResolvedValue(null);
    const result = await createPortalSession();
    expect(result).toEqual({ success: false, error: "You must be signed in" });
  });

  it("requires a Stripe customer", async () => {
    const result = await createPortalSession();
    expect(result).toEqual({ success: false, error: "No billing account found" });
    expect(stripe.billingPortal.sessions.create).not.toHaveBeenCalled();
  });

  it("opens the portal returning to the billing section", async () => {
    mockGetBillingUser.mockResolvedValue({ ...freeUser, isPro: true, stripeCustomerId: "cus_1" });

    const result = await createPortalSession();

    expect(result).toEqual({ success: true, data: { url: "https://billing.stripe.test/p_1" } });
    expect(stripe.billingPortal.sessions.create).toHaveBeenCalledWith({
      customer: "cus_1",
      return_url: "https://devstash.test/settings#billing",
    });
  });

  it("returns a friendly error when Stripe fails", async () => {
    mockGetBillingUser.mockResolvedValue({ ...freeUser, stripeCustomerId: "cus_1" });
    stripe.billingPortal.sessions.create.mockRejectedValue(new Error("No configuration"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await createPortalSession();

    expect(result).toEqual({ success: false, error: "Could not open billing. Please try again." });
  });
});

describe("syncCheckoutSession", () => {
  const subscription = { id: "sub_1", customer: "cus_1", status: "active" };

  it("requires a signed-in user", async () => {
    mockAuth.mockResolvedValue(null);
    const result = await syncCheckoutSession("cs_test_abc");
    expect(result).toEqual({ success: false, error: "You must be signed in" });
  });

  it("rejects an invalid session id", async () => {
    const result = await syncCheckoutSession("not-a-session");
    expect(result).toEqual({ success: false, error: "Invalid checkout session" });
    expect(stripe.checkout.sessions.retrieve).not.toHaveBeenCalled();
  });

  it("rejects another user's checkout session", async () => {
    stripe.checkout.sessions.retrieve.mockResolvedValue({ client_reference_id: "user-2", subscription });

    const result = await syncCheckoutSession("cs_test_abc");

    expect(result).toEqual({ success: false, error: "Invalid checkout session" });
    expect(mockSyncSubscription).not.toHaveBeenCalled();
  });

  it("syncs the expanded subscription and returns the Pro status", async () => {
    stripe.checkout.sessions.retrieve.mockResolvedValue({ client_reference_id: "user-1", subscription });
    mockSyncSubscription.mockResolvedValue({ userId: "user-1", isPro: true });

    const result = await syncCheckoutSession("cs_test_abc");

    expect(result).toEqual({ success: true, data: { isPro: true } });
    expect(stripe.checkout.sessions.retrieve).toHaveBeenCalledWith("cs_test_abc", {
      expand: ["subscription"],
    });
    expect(mockSyncSubscription).toHaveBeenCalledWith(subscription);
  });

  it("returns a friendly error when Stripe fails", async () => {
    stripe.checkout.sessions.retrieve.mockRejectedValue(new Error("No such session"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await syncCheckoutSession("cs_test_abc");

    expect(result.success).toBe(false);
  });
});
