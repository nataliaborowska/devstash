import { toast } from "sonner";

export const BILLING_SETTINGS_PATH = "/settings#billing";

interface ActionError {
  error: string;
  code?: "LIMIT_REACHED";
}

/** Shows an action's error toast, with an Upgrade button when a free-tier limit was hit. */
export function toastActionError(result: ActionError, navigate: (href: string) => void): void {
  if (result.code === "LIMIT_REACHED") {
    toast.error(result.error, {
      action: { label: "Upgrade", onClick: () => navigate(BILLING_SETTINGS_PATH) },
    });
    return;
  }
  toast.error(result.error);
}
