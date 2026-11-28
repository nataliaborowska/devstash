import { z } from "zod";

export const BILLING_INTERVALS = ["monthly", "yearly"] as const;

export const billingIntervalSchema = z.enum(BILLING_INTERVALS);

export const checkoutSessionIdSchema = z.string().regex(/^cs_(test|live)_[A-Za-z0-9]+$/);
