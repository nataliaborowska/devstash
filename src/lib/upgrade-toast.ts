import { toast } from "sonner";
import { createCheckoutSession } from "@/actions/billing";

export const BILLING_SETTINGS_PATH = "/settings#billing";

interface ActionError {
  error: string;
  code?: "LIMIT_REACHED";
}

/** Starts a monthly Pro Checkout and sends the browser to Stripe, or shows an error toast. */
export async function startProCheckout(): Promise<void> {
  const toastId = toast.loading("Redirecting to checkout…");
  const result = await createCheckoutSession("monthly");
  if (!result.success) {
    toast.error(result.error, { id: toastId });
    return;
  }
  window.location.assign(result.data.url);
}

/** Shows an action's error toast, with an Upgrade button to Stripe Checkout when a free-tier limit was hit. */
export function toastActionError(result: ActionError): void {
  if (result.code === "LIMIT_REACHED") {
    toast.error(result.error, {
      action: { label: "Upgrade", onClick: () => void startProCheckout() },
    });
    return;
  }
  toast.error(result.error);
}
