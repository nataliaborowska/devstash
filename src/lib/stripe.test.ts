import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("stripe", () => ({
  default: vi.fn(function Stripe(this: { key: string }, key: string) {
    this.key = key;
  }),
}));

async function loadStripeModule() {
  vi.resetModules();
  return import("@/lib/stripe");
}

beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "");
  vi.stubEnv("STRIPE_PRICE_ID_MONTHLY", "");
  vi.stubEnv("STRIPE_PRICE_ID_YEARLY", "");
  vi.stubEnv("AUTH_URL", "");
});

describe("getStripe", () => {
  it("throws without a secret key", async () => {
    const { getStripe } = await loadStripeModule();

    expect(() => getStripe()).toThrow("STRIPE_SECRET_KEY is not set");
  });

  it("creates the client once and reuses it", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_123");
    const { getStripe } = await loadStripeModule();
    const Stripe = (await import("stripe")).default;

    const first = getStripe();
    const second = getStripe();

    expect(first).toBe(second);
    expect(Stripe).toHaveBeenCalledTimes(1);
    expect(Stripe).toHaveBeenCalledWith("sk_test_123");
  });
});

describe("getPriceId", () => {
  it("returns the monthly and yearly price ids", async () => {
    vi.stubEnv("STRIPE_PRICE_ID_MONTHLY", "price_monthly");
    vi.stubEnv("STRIPE_PRICE_ID_YEARLY", "price_yearly");
    const { getPriceId } = await loadStripeModule();

    expect(getPriceId("monthly")).toBe("price_monthly");
    expect(getPriceId("yearly")).toBe("price_yearly");
  });

  it("throws when the price is not configured", async () => {
    const { getPriceId } = await loadStripeModule();

    expect(() => getPriceId("monthly")).toThrow("monthly");
    expect(() => getPriceId("yearly")).toThrow("yearly");
  });
});

describe("getAppUrl", () => {
  it("strips trailing slashes from AUTH_URL", async () => {
    vi.stubEnv("AUTH_URL", "https://devstash.io/");
    const { getAppUrl } = await loadStripeModule();

    expect(getAppUrl()).toBe("https://devstash.io");
  });

  it("falls back to localhost outside production", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const { getAppUrl } = await loadStripeModule();

    expect(getAppUrl()).toBe("http://localhost:3000");
  });

  it("throws in production without AUTH_URL", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { getAppUrl } = await loadStripeModule();

    expect(() => getAppUrl()).toThrow("AUTH_URL is not set");
  });

  it("uses AUTH_URL in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_URL", "https://devstash.io");
    const { getAppUrl } = await loadStripeModule();

    expect(getAppUrl()).toBe("https://devstash.io");
  });
});

describe("isActiveSubscriptionStatus", () => {
  it.each(["active", "trialing", "past_due"])("grants Pro for %s", async (status) => {
    const { isActiveSubscriptionStatus } = await loadStripeModule();

    expect(isActiveSubscriptionStatus(status)).toBe(true);
  });

  it.each(["unpaid", "canceled", "incomplete", "incomplete_expired", "paused"])(
    "does not grant Pro for %s",
    async (status) => {
      const { isActiveSubscriptionStatus } = await loadStripeModule();

      expect(isActiveSubscriptionStatus(status)).toBe(false);
    }
  );
});
