import { describe, expect, it } from "vitest";
import { BILLING_INTERVALS, billingIntervalSchema, checkoutSessionIdSchema } from "@/lib/validations/billing";

describe("billingIntervalSchema", () => {
  it("accepts monthly and yearly", () => {
    expect(BILLING_INTERVALS).toEqual(["monthly", "yearly"]);
    expect(billingIntervalSchema.parse("monthly")).toBe("monthly");
    expect(billingIntervalSchema.parse("yearly")).toBe("yearly");
  });

  it.each(["weekly", "", "Monthly", 1, null])("rejects %s", (value) => {
    expect(billingIntervalSchema.safeParse(value).success).toBe(false);
  });
});

describe("checkoutSessionIdSchema", () => {
  it.each(["cs_test_a1B2c3", "cs_live_XYZ789"])("accepts %s", (value) => {
    expect(checkoutSessionIdSchema.safeParse(value).success).toBe(true);
  });

  it.each(["", "cs_abc", "cs_prod_abc", "cs_test_", "cs_test_abc-def", "sub_123", "cs_test_abc/../x"])(
    "rejects %s",
    (value) => {
      expect(checkoutSessionIdSchema.safeParse(value).success).toBe(false);
    }
  );
});
