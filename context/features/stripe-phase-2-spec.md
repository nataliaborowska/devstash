# Stripe Integration — Phase 2: Integration & UI

## Overview

Build on Phase 1 (`stripe-phase-1-spec.md`) to make Pro purchasable and enforced: Stripe sync logic, the webhook endpoint, Checkout / Customer Portal / success-sync server actions, free-tier limits enforced in create actions, a Billing section on `/settings`, subscription cancellation on account delete, and updated upgrade links. End-to-end verification needs the **Stripe CLI** (`stripe listen`).

Reference: `docs/stripe-integration-plan.md` (§5, §6.4–6.6, §6.8–6.9, §7.3–7.8, §8, §9).

## Requirements

- Phase 1 is merged (`src/lib/stripe.ts`, `src/lib/usage-limits.ts`, `src/lib/db/billing.ts`, `src/lib/validations/billing.ts`, `session.user.isPro`)
- Hosted Stripe Checkout (`mode: "subscription"`) and Customer Portal. No card UI
- The webhook is the source of truth. The Checkout success redirect also syncs straight away, so Pro shows without waiting for the webhook
- Free users get blocked at 50 items / 3 collections with an upgrade prompt. Existing over-limit data is untouched
- Pro access runs to the end of the paid period after cancelling (cancel at period end)

## Sync Logic — `src/lib/billing.ts`

- `syncSubscription(subscription)`: resolves the user with `findUserIdForCustomer(customerId, subscription.metadata.userId)`. Unknown user → no-op (returns `null`). Writes `isPro = isActiveSubscriptionStatus(status)`, `stripeCustomerId`, and `stripeSubscriptionId` (set to `null` when `canceled` / `incomplete_expired`)
- `syncSubscriptionById(id)`: `stripe.subscriptions.retrieve(id)`, then `syncSubscription`
- `HANDLED_EVENTS`: `checkout.session.completed`, `customer.subscription.created|updated|deleted|paused|resumed`
- `handleStripeEvent(event)`: ignores unhandled types. `checkout.session.completed` only when `mode === "subscription"`. Always **re-fetches** the subscription instead of trusting the event payload, so repeated or out-of-order events end up correct
- No `invoice.*` handlers (failed renewals arrive as `customer.subscription.updated` / `deleted`)

## Webhook — `src/app/api/webhooks/stripe/route.ts`

- `POST` only. Reads the raw body with `await request.text()`, then `stripe.webhooks.constructEvent(body, stripe-signature, STRIPE_WEBHOOK_SECRET)`
- Missing signature or secret, or an invalid signature → `400`. Handler error → `500` (Stripe retries). Success → `200 { success: true, data: { received: true } }`
- Node runtime (default). Not added to the `src/proxy.ts` matcher (the signature is the authentication). Not rate limited
- The logic stays in `src/lib/billing.ts`. The route is a thin wrapper

## Server Actions — `src/actions/billing.ts`

Follow the existing `{ success, data | error }` pattern: `auth()` check, Zod validation, `try/catch` with friendly errors.

- `createCheckoutSession(interval)`: rejects users who are already Pro. Gets or creates the Stripe Customer (`metadata.userId`, idempotency key `customer-create-<userId>`, saved with `setStripeCustomerId`). Creates the Checkout Session with `customer`, `client_reference_id: userId`, `line_items: [{ price: getPriceId(interval), quantity: 1 }]`, `subscription_data.metadata.userId`, `allow_promotion_codes: true`, `success_url: <AUTH_URL>/settings?checkout=success&session_id={CHECKOUT_SESSION_ID}#billing`, `cancel_url: <AUTH_URL>/settings?checkout=canceled#billing`. Returns `{ url }`
- `createPortalSession()`: requires `stripeCustomerId`. `return_url: <AUTH_URL>/settings#billing`. Returns `{ url }`
- `syncCheckoutSession(sessionId)`: validates with `checkoutSessionIdSchema`. Retrieves the session with `expand: ["subscription"]`. Rejects it if `client_reference_id !== session.user.id`. Then calls `syncSubscription` and returns `{ isPro }`

## Feature Gating

- `src/actions/items.ts` `createItem`: after validation, `if (!(await canCreateItem(userId, session.user.isPro)))` → `{ success: false, error: ITEM_LIMIT_ERROR, code: "LIMIT_REACHED" }`. Add `code?: "LIMIT_REACHED"` to `CreateItemResult`
- `src/actions/collections.ts` `createCollection`: same with `canCreateCollection` / `COLLECTION_LIMIT_ERROR`
- Update, delete, favorite, and pin are unchanged
- `create-item-dialog.tsx` / `create-collection-dialog.tsx`: on `code === "LIMIT_REACHED"`, show `toast.error` with an **Upgrade** action → `/settings#billing`. The dialog stays open
- Future Pro-only features (AI, file uploads, custom types, export) will gate on `session.user.isPro`. Nothing to build now

## Account Deletion — `src/actions/profile.ts`

- In `deleteAccount`, before the DB transaction: if the user has `stripeSubscriptionId`, call `stripe.subscriptions.cancel(id)`. If Stripe throws → return an error and **don't** delete the user (fail closed)
- Keep the Stripe Customer (for invoices). The resulting `customer.subscription.deleted` webhook finds no user and does nothing

## UI

### Settings — `src/app/settings/page.tsx`

- Read `searchParams` (`checkout`, `session_id`, `upgrade`)
- If `checkout=success` and there's a `session_id`: call `syncCheckoutSession` server-side, then `redirect("/settings?checkout=done#billing")` (keep `redirect` outside `try/catch`). The `jwt` callback re-reads `isPro`, so the next render shows Pro
- Load `getBillingUser` and `getUserUsageStats` together with `getProfileUser`
- New **Billing** section (`id="billing"`, `scroll-mt-20`) between Editor Preferences and Account. Subtitle becomes "Manage your editor, plan, and account"

### Billing Section — `src/components/settings/billing-section.tsx` (client)

- Props: `isPro`, `hasBillingAccount`, `itemCount`, `collectionCount`, `defaultInterval`, `checkoutStatus`
- Uses `getUsageSummary` from `src/lib/usage-limits.ts`
- **Free:** "Free plan" plus usage rows ("12 / 50 items", "2 / 3 collections", highlighted when at the limit), a Monthly/Yearly segmented toggle (same style as `pricing-cards.tsx`), and an "Upgrade to Pro" button showing $8/month or $72/year ("Save 25%"). Prices come from `PRICING_PLANS` in `src/lib/homepage.ts`
- **Pro:** a "Pro" badge, "Unlimited items and collections", and a **Manage subscription** button (Portal)
- Buttons: `useTransition`, "Redirecting…" while pending and disabled, then `window.location.assign(url)`. On error, `toast.error`
- `checkoutStatus`: `"done"` → success toast "Welcome to Pro!", `"canceled"` → info toast "Checkout canceled". Show it once (`useEffect`), then clean the query with `router.replace("/settings#billing")`
- Same row styling as the Account section (`rounded-lg border bg-card divide-y`, `flex-col sm:flex-row`), with 44px touch targets on mobile

### Entry Points

- `src/lib/homepage.ts`: signed-in Pro CTA → `/settings?upgrade=monthly#billing`. `pricing-cards.tsx` passes the selected interval (`?upgrade=yearly`). Remove the "Stripe isn't built yet" comment. Update `homepage.test.ts`
- User menu: a small "PRO" badge when `isPro` (add `isPro` to `getSidebarUser`'s `select` and the `SidebarUser` type)

## Stripe Dashboard

Follow `docs/stripe-integration-plan.md` §8 steps 4–11:

- **Customer Portal:** payment method updates, invoices, cancel at period end, and switching between the two Pro prices. **Save** the configuration (the Portal API fails until it's saved)
- **Dunning:** Smart Retries on. When all retries fail → cancel the subscription
- **Production webhook** `https://<domain>/api/webhooks/stripe` with the six handled events. Set its signing secret as `STRIPE_WEBHOOK_SECRET` in Vercel
- **Local:** `stripe login` then `stripe listen --forward-to localhost:3000/api/webhooks/stripe`. Put the printed `whsec_…` in `.env`
- Add Vercel env vars **before** merging (pushing `master` auto-deploys production). Then switch to live mode, repeat the setup, and do one real purchase and refund it

## Testing

### Unit (Vitest; mock `@/lib/stripe`, `@/auth`, `@/lib/prisma`, `next/navigation`)

- `src/lib/billing.test.ts`: `syncSubscription` for active / trialing / past_due → Pro, canceled → not Pro with the id cleared, unknown customer → no write, metadata fallback; `handleStripeEvent` ignores unhandled events, skips non-subscription checkouts, re-fetches on `customer.subscription.*`, propagates errors
- `src/actions/billing.test.ts`: signed out, invalid interval, already Pro, creates the customer once / reuses an existing one, URLs built from `AUTH_URL`, Stripe errors → friendly message, portal without a customer, `syncCheckoutSession` rejects another user's session and invalid ids
- `src/actions/items.test.ts` / `collections.test.ts`: free at the limit → `LIMIT_REACHED` and no insert; under the limit → created; Pro → created
- `src/actions/profile.test.ts`: cancels the subscription before deleting; aborts if Stripe throws; skips Stripe without a subscription
- `src/lib/homepage.test.ts`: updated Pro links

### Manual (test mode with `stripe listen` running)

- Upgrade monthly with `4242 4242 4242 4242` → $8.00/month in Checkout → back on Settings as Pro immediately, success toast, `session_id` removed from the URL; the CLI shows webhooks returning 200; DB (development branch) has `isPro`, customer id, and subscription id
- Upgrade yearly (second user) → $72.00/year
- Cancel Checkout → "canceled" toast, still Free
- Declined card `4000 0000 0000 9995` → stays Free. 3DS card `4000 0025 0000 3155` → works after the challenge
- Portal: switch the interval → still Pro. Cancel at period end → still Pro. `stripe subscriptions cancel sub_…` → Free after reload
- Stop `stripe listen`, then check out → still Pro through the success sync. Restart → the late webhook is harmless
- `stripe events resend <evt>` for an old event → state stays correct
- `curl -X POST localhost:3000/api/webhooks/stripe -d '{}'` → 400
- Free user at 50 items / 3 collections → limit toast with Upgrade action. Pro → no limit. Over-limit demo user can still edit and delete
- Delete a Pro account → subscription canceled in Stripe, user removed
- Double-click Upgrade → one Stripe Customer
- Homepage Pro CTA (signed in) → Settings billing with the chosen interval
- 375px mobile layout of the Billing section
- `npm test`, `npm run lint`, `npm run build` pass

## Notes

- No schema migration. Don't store period end or price. If "Pro until …" is wanted later, read `items.data[0].current_period_end` live or add columns
- `past_due` keeps Pro during retries (change `isActiveSubscriptionStatus` if not)
- Taxes/VAT (Stripe Tax) are out of scope
- After completing, tick "Stripe billing + upgrade flow" and "Free tier limits enforced" in `context/project-overview.md`
