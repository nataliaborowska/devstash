import { beforeEach, describe, expect, it, vi } from "vitest";

const { toastMock, createCheckoutSessionMock } = vi.hoisted(() => ({
  toastMock: { error: vi.fn(), loading: vi.fn(() => "toast-id") },
  createCheckoutSessionMock: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("@/actions/billing", () => ({ createCheckoutSession: createCheckoutSessionMock }));

import { startProCheckout, toastActionError } from "./upgrade-toast";

const assignMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("window", { location: { assign: assignMock } });
});

describe("startProCheckout", () => {
  it("starts a monthly checkout and redirects to Stripe", async () => {
    createCheckoutSessionMock.mockResolvedValue({
      success: true,
      data: { url: "https://checkout.stripe.com/c/pay/cs_test" },
    });

    await startProCheckout();

    expect(createCheckoutSessionMock).toHaveBeenCalledWith("monthly");
    expect(assignMock).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_test");
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("replaces the loading toast with an error and does not redirect on failure", async () => {
    createCheckoutSessionMock.mockResolvedValue({ success: false, error: "You're already on Pro" });

    await startProCheckout();

    expect(toastMock.error).toHaveBeenCalledWith("You're already on Pro", { id: "toast-id" });
    expect(assignMock).not.toHaveBeenCalled();
  });
});

describe("toastActionError", () => {
  it("shows a plain error toast for ordinary errors", () => {
    toastActionError({ error: "Something went wrong" });

    expect(toastMock.error).toHaveBeenCalledWith("Something went wrong");
  });

  it("adds an Upgrade action that starts checkout when a limit was reached", async () => {
    createCheckoutSessionMock.mockResolvedValue({
      success: true,
      data: { url: "https://checkout.stripe.com/c/pay/cs_test" },
    });

    toastActionError({ error: "Free plan limit reached", code: "LIMIT_REACHED" });

    const [message, options] = toastMock.error.mock.calls[0] as unknown as [
      string,
      { action: { label: string; onClick: () => void } },
    ];
    expect(message).toBe("Free plan limit reached");
    expect(options.action.label).toBe("Upgrade");

    options.action.onClick();
    await vi.waitFor(() => expect(assignMock).toHaveBeenCalled());
    expect(createCheckoutSessionMock).toHaveBeenCalledWith("monthly");
  });
});
