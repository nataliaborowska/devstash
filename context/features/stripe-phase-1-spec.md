# Stripe Integration — Phase 1: Core Infrastructure

## Overview

Lay the groundwork for DevStash Pro subscriptions ($8/month, $72/year): install the Stripe SDK, add the Stripe client and plan config, add a usage-limits module for the free tier (50 items, 3 collections), add the billing DB helpers and validation schemas, and sync `isPro` into the session. None of this needs the Stripe CLI, a webhook, or any UI. The checkout flow, webhooks, enforcing limits, and the Billing UI come in Phase 2 (`stripe-phase-2-spec.md`).

Reference: `docs/stripe-integration-plan.md` (§2, §4, §6.1–6.3, §6.7, §7.2).

## Requirements

- No schema migration. `User` already has `isPro`, `stripeCustomerId @unique`, and `stripeSubscriptionId @unique`
- `npm install stripe` (server SDK only; no `@stripe/stripe-js`, since Checkout is a hosted redirect)
- The app must still build and run with no `STRIPE_*` env vars set (the Stripe client is created lazily)
- No visible behavior change in this phase: limits are defined but **not enforced** yet

## Stripe Client — `src/lib/stripe.ts`

- `BillingInterval` type: `"monthly" | "yearly"`
- `getStripe()`: lazy singleton `new Stripe(process.env.STRIPE_SECRET_KEY)`. Throws a clear error if the key is missing. Don't pin `apiVersion`; use the SDK default
- `getPriceId(interval)`: returns `STRIPE_PRICE_ID_MONTHLY` / `STRIPE_PRICE_ID_YEARLY`. Throws if the price isn't configured
- `getAppUrl()`: `AUTH_URL` without a trailing slash. Falls back to `http://localhost:3000` only outside production. Throws in production if unset. Never derived from request headers
- `isActiveSubscriptionStatus(status)`: `true` for `active`, `trialing`, `past_due`; `false` for `unpaid`, `canceled`, `incomplete`, `incomplete_expired`, `paused`
- Read only `status`, `id`, `customer`, and `metadata` from subscriptions. Don't use `current_period_end` on the subscription (newer API versions moved it to subscription items)

## Usage Limits — `src/lib/usage-limits.ts`

- Constants: `FREE_ITEM_LIMIT = 50`, `FREE_COLLECTION_LIMIT = 3`
- User-facing messages: `ITEM_LIMIT_ERROR`, `COLLECTION_LIMIT_ERROR` (e.g. "Free plan is limited to 50 items. Upgrade to Pro for unlimited items.")
- Pure helpers:
  - `isUnderLimit(count, limit, isPro)`: `isPro || count < limit`
  - `getUsageSummary({ itemCount, collectionCount, isPro })`: returns `{ items: { used, limit | null, atLimit }, collections: { used, limit | null, atLimit } }`, with `limit: null` for Pro. Phase 2's Billing section and dialogs use this
- DB helpers (owner-scoped `prisma.*.count({ where: { userId } })`):
  - `canCreateItem(userId, isPro)`: returns `true` straight away for Pro (no query)
  - `canCreateCollection(userId, isPro)`: same
- Policy: users over the limit (e.g. the demo user with 17 items / 5 collections, or a cancelled Pro user) keep all their data. Limits only block new creates. Updates and deletes are never limited
- Count-then-insert races at the boundary are acceptable (soft limit)

## Billing DB Helpers — `src/lib/db/billing.ts`

- `BillingUser` type: `{ id, email, name, isPro, stripeCustomerId, stripeSubscriptionId }`
- `getBillingUser(userId)`: `findUnique` with `select`
- `setStripeCustomerId(userId, stripeCustomerId)`
- `findUserIdForCustomer(customerId, metadataUserId?)`: looks up by `stripeCustomerId` first, then falls back to the user id from metadata, otherwise `null`
- `updateSubscriptionState(userId, { stripeCustomerId, stripeSubscriptionId, isPro })`

## Validation — `src/lib/validations/billing.ts`

- `BILLING_INTERVALS = ["monthly", "yearly"] as const`, `billingIntervalSchema = z.enum(BILLING_INTERVALS)`
- `checkoutSessionIdSchema`: `/^cs_(test|live)_[A-Za-z0-9]+$/`

## Session `isPro` Sync

The Node `jwt` callback in `src/auth.ts` already reads the user row on every session check (for `passwordChangedAt`). Widen that same query rather than adding one. This is the workaround from `context/research/stripe-integration-research.md`: don't rely on `trigger === "update"`.

- `src/auth.ts`: replace `getPasswordChangedAt` with `getTokenUserState(userId)`, which returns `{ passwordChangedAt, isPro }` or `undefined` (one `select: { passwordChangedAt: true, isPro: true }`)
  - On sign-in: set `token.id`, `token.passwordChangedAt`, `token.isPro`
  - On every later check: keep the existing password-change revocation (return `null` on mismatch or deleted user), then `token.isPro = state.isPro`
- `src/auth.config.ts` `session` callback: `session.user.isPro = token.isPro === true` (edge-safe, reads only the token)
- `src/types/next-auth.d.ts`: `Session.user.isPro: boolean`, `JWT.isPro?: boolean`
- Gate in server actions and route handlers with `session.user.isPro`, never in the proxy

## Environment Variables

Add to `.env` (test-mode values) and document for `.env.production` / Vercel:

```bash
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...        # used in Phase 2
STRIPE_PRICE_ID_MONTHLY=price_...      # $8 / month
STRIPE_PRICE_ID_YEARLY=price_...       # $72 / year
```

`AUTH_URL` (existing) is reused for redirect URLs. No publishable key is needed.

## Stripe Dashboard (test mode)

Follow `docs/stripe-integration-plan.md` §8 steps 1–3: create the **DevStash Pro** product with an $8/month and a $72/year recurring price, and copy the secret key and both price IDs into `.env`. The Portal, webhooks, and live mode come in Phase 2.

## Testing

Colocated Vitest tests (Node environment, Prisma mocked with `vi.mock`, env through `vi.stubEnv`, never hitting Stripe or the real DB):

- **`src/lib/usage-limits.test.ts`** (required)
  - `isUnderLimit`: below, at, and above the limit; Pro always `true`
  - `canCreateItem`: 49 → `true`, 50 → `false`, 75 (over the limit) → `false`; Pro → `true` **without calling** `prisma.item.count`
  - `canCreateCollection`: 2 → `true`, 3 → `false`; Pro → `true` without a query
  - Counts are scoped to the given `userId`
  - `getUsageSummary`: free at/under/over limits sets `atLimit` correctly; Pro gives `limit: null`, `atLimit: false`
  - Constants match the project spec (50 / 3)
- `src/lib/stripe.test.ts`: `getPriceId` monthly/yearly/missing; `getAppUrl` trailing slash, dev fallback, throws in production without `AUTH_URL`; `isActiveSubscriptionStatus` for every status; `getStripe` throws without a key
- `src/lib/db/billing.test.ts`: `findUserIdForCustomer` (customer match, metadata fallback, neither → `null`), `updateSubscriptionState` / `setStripeCustomerId` call arguments
- `src/lib/validations/billing.test.ts`: interval enum, valid/invalid checkout session ids
- Manual: on the Neon **development** branch, set `isPro = true` for a test user with SQL, reload, and check that `session.user.isPro` changes without signing out (e.g. log it in a server component, then remove the log). Password-change revocation still works
- `npm test`, `npm run lint`, `npm run build` (with `STRIPE_*` unset) all pass

## Notes

- Don't enforce limits, add UI, or add the webhook route in this phase
- Keep `src/proxy.ts` unchanged
- Don't touch `prisma/schema.prisma`
