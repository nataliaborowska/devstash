# Stripe Integration Plan — DevStash Pro

> Generated 2026-11-28 from `context/research/stripe-integration-research.md`.
> Goal: Stripe subscriptions for **DevStash Pro** — **$8/month** or **$72/year** — that flip `User.isPro`, plus free tier limits (50 items, 3 collections).

---

## Table of Contents

1. [Summary](#1-summary)
2. [Current State Analysis](#2-current-state-analysis)
3. [Feature Gating Analysis](#3-feature-gating-analysis)
4. [API, Action & Env Patterns](#4-api-action--env-patterns)
5. [Architecture](#5-architecture)
6. [Files to Create](#6-files-to-create)
7. [Files to Modify](#7-files-to-modify)
8. [Stripe Dashboard Setup](#8-stripe-dashboard-setup)
9. [Testing Checklist](#9-testing-checklist)
10. [Implementation Order](#10-implementation-order)
11. [Risks & Open Questions](#11-risks--open-questions)

---

## 1. Summary

- **No schema migration is needed.** `User` already has `isPro`, `stripeCustomerId @unique`, and `stripeSubscriptionId @unique`.
- **No Stripe code exists yet.** The `stripe` package is not installed. No `isPro` reads outside generated Prisma code.
- **Session sync costs no extra query.** The Node `jwt` callback in `src/auth.ts` already runs `prisma.user.findUnique` on every session check (for `passwordChangedAt`). Add `isPro` to that same `select`. This applies the research note's "always sync from DB" workaround without a second query.
- **Use hosted Stripe Checkout and the Customer Portal.** No card UI to build, no `@stripe/stripe-js` needed. Server actions return a redirect URL.
- **The webhook is the source of truth.** It always re-fetches the subscription from Stripe and writes the current state, so it handles out-of-order and repeated events.
- **The checkout success page syncs straight away.** It reads the session with `session_id` and syncs immediately, so the user sees Pro without waiting for the webhook.
- **Free limits are enforced in the server actions** `createItem` and `createCollection`.
- **Delete account must cancel the Stripe subscription.** Otherwise a deleted user keeps getting billed.

---

## 2. Current State Analysis

### 2.1 User model (`prisma/schema.prisma`)

```prisma
model User {
  id                   String    @id @default(cuid())
  email                String    @unique
  password             String?
  passwordChangedAt    DateTime?
  ...
  isPro                Boolean   @default(false)
  stripeCustomerId     String?   @unique
  stripeSubscriptionId String?   @unique
  editorPreferences    Json?
  ...
}
```

- All three billing fields exist and are unused.
- `@unique` on `stripeCustomerId` lets the webhook look up users with `findUnique({ where: { stripeCustomerId } })`.
- We don't store the price, interval, period end, or cancel-at-period-end. The Settings page can fetch these live from Stripe when needed (one API call, Pro users only). No migration needed. If we later want a "renews on …" line without an API call, add `stripePriceId` and `stripeCurrentPeriodEnd` then.

### 2.2 NextAuth configuration

The config is split for edge compatibility:

| File | Role |
|---|---|
| `src/auth.config.ts` | Edge-safe config: pages, providers (placeholder credentials), basic `jwt` (sets `token.id`) and `session` (copies `token.id` → `session.user.id`) callbacks |
| `src/auth.ts` | Node config: `PrismaAdapter`, `session: { strategy: "jwt" }`, real Credentials `authorize` (bcrypt), and an overriding `jwt` callback |
| `src/types/next-auth.d.ts` | Extends `Session.user` with `id`, and `JWT` with `id` and `passwordChangedAt` |
| `src/proxy.ts` | Next 16 proxy, uses `auth` from `@/auth`, protects `/dashboard`, `/profile`, `/settings`, `/items`, `/collections`, `/favorites` |

The current Node `jwt` callback:

```ts
async jwt({ token, user }) {
  if (user?.id) {
    token.id = user.id;
    token.passwordChangedAt = (await getPasswordChangedAt(user.id)) ?? null;
    return token;
  }
  if (typeof token.id !== "string") return token;

  const passwordChangedAt = await getPasswordChangedAt(token.id);   // ← DB hit on every validation
  if (passwordChangedAt === undefined || passwordChangedAt !== (token.passwordChangedAt ?? null)) {
    return null;
  }
  return token;
},
```

**Implication:** every `auth()` call already reads the user row. Widen `getPasswordChangedAt` into `getTokenUserState` returning `{ passwordChangedAt, isPro }`, and set `token.isPro` on every pass. This is the research note's workaround (avoid `trigger === "update"`), with zero added queries. After a webhook or a success-page sync, the next request or page reload shows Pro.

### 2.3 How user data is accessed

- **Server actions** (`src/actions/*.ts`): `const session = await auth(); if (!session?.user?.id) return { success: false, error: "You must be signed in" };` then Zod `safeParse`, then owner-scoped DB helpers from `src/lib/db/*`, inside `try/catch` returning `{ success, data | error }`.
- **Server components / pages**: `auth()` and redirect to `/sign-in?callbackUrl=…`, then load data through `src/lib/db/users.ts` helpers (`getSidebarUser`, `getProfileUser`, `getEditorPreferences`).
- **Client components**: no `useSession()` / `SessionProvider` anywhere. Data comes in as props or through context providers in `DashboardShell` (e.g. `EditorPreferencesProvider`, `CollectionOptionsProvider`). For `isPro` on the client, pass it as a prop from server components the same way.
- **API routes**: only `src/app/api/auth/register`, `api/auth/verify-email`, `api/auth/[...nextauth]`, and `api/items/[id]` (GET item detail).

### 2.4 Existing subscription/payment code

None. The only Pro-related code:

- `src/lib/homepage.ts`: `PRICING_PLANS` ($8/month, $72/year, feature lists) and `getHomepageLinks()`, where signed-in "Upgrade to Pro" goes to `/settings` with the comment *"Stripe isn't built yet"*.
- `src/components/homepage/pricing-cards.tsx`: a client-side monthly/yearly toggle.
- Sidebar: a static "PRO" badge next to the Files and Images types.

---

## 3. Feature Gating Analysis

### 3.1 Free tier limits (project spec)

| Plan | Items | Collections | AI | File uploads | Custom types | Export |
|---|---|---|---|---|---|---|
| Free | 50 | 3 | ❌ | Images only | ❌ | ❌ |
| Pro | ∞ | ∞ | ✅ | All | ✅ | ✅ |

### 3.2 Where counts can be checked

| Mutation | Location | Today |
|---|---|---|
| Create item | `createItem` in `src/actions/items.ts` → `createItem` in `src/lib/db/items.ts` | No limit |
| Create collection | `createCollection` in `src/actions/collections.ts` → `createCollection` in `src/lib/db/collections.ts` | No limit |
| Update/delete | — | Never limited; a downgraded user can still edit and delete everything |

Existing count queries we can reuse or mirror: `getItemStats(userId)` and `getUserUsageStats(userId)` (both `prisma.item.count({ where: { userId } })` and `prisma.collection.count({ where: { userId } })`).

**Policy for over-limit users** (e.g. the demo user has 17 items and 5 collections, or a Pro user who cancels): keep all existing data and block only new creates until the user is under the limit. Don't delete or hide anything.

**Race condition:** two parallel creates at 49/50 could both pass a "count then insert" check. This is fine for a soft limit. A strict limit would need a transaction with `SELECT … FOR UPDATE` on the user row, which isn't worth it here.

### 3.3 Pro-only features

None of these exist yet, so this phase only adds the shared helper (`requirePro` / `isPro` from session) for those features to call later:

- **File uploads** (R2, not built). Free gets images only. `CREATABLE_ITEM_TYPES` currently excludes file and image anyway.
- **AI** (`/api/ai/*`, not built).
- **Custom item types** (not built).
- **Export** (not built).
- The sidebar "PRO" badge on Files and Images stays as is.

### 3.4 Settings page structure (`src/app/settings/page.tsx`)

A server component: `auth()` → `getProfileUser()`, then sections stacked in `max-w-3xl space-y-8`:

1. **Editor Preferences**: `<EditorPreferencesForm />` (auto-save)
2. **Account**: a bordered `bg-card divide-y` list of rows (`flex-col sm:flex-row justify-between p-4`) holding Change password (if `hasPassword`) and Delete account

Add a **Billing** section (`id="billing"`) between them using the same row styling: current plan, usage vs limits, and either Upgrade buttons (monthly/yearly) or Manage subscription.

---

## 4. API, Action & Env Patterns

### 4.1 API routes

`src/app/api/auth/register/route.ts` is the reference:

- `export async function POST(request: Request)`
- Parses the body defensively (`try { await request.json() } catch → 400`)
- Returns `NextResponse.json({ success, data | error }, { status })`, with 400/409/429/500 as appropriate
- Uses lib singletons (`prisma`, `rate-limit`, `email`)

The Stripe webhook follows this pattern, except that it reads the **raw body** with `await request.text()` for signature checks. Route Handlers aren't body-parsed, so nothing else is needed.

**Proxy:** `src/proxy.ts` uses an explicit `matcher` that doesn't include `/api/webhooks/*`, so the webhook is public by default. **Don't** add it to the matcher.

### 4.2 Server action error handling

```ts
export type XResult = { success: true; data: T } | { success: false; error: string };

const session = await auth();
if (!session?.user?.id) return { success: false, error: "You must be signed in" };
const parsed = schema.safeParse(input);
if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
try { … return { success: true, data }; }
catch (error) { console.error(error); return { success: false, error: "Could not … Please try again." }; }
```

- Clients show `error` through a sonner toast.
- `redirect()` must stay **outside** `try/catch` (see `deleteCollection`), because it works by throwing.
- Tests live next to the code (`*.test.ts`) and mock `@/auth`, `@/lib/prisma`, `next/navigation`, and third-party clients.

### 4.3 Environment variables

- Read directly through `process.env.X` in lib singletons (`src/lib/email.ts`: `new Resend(process.env.RESEND_API_KEY)`, with a fallback `EMAIL_FROM ?? "…"`).
- Feature flags in `src/lib/feature-flags.ts` (`=== "true"` opt-in).
- `AUTH_URL` is the canonical app origin for absolute links. `register` uses `process.env.AUTH_URL ?? request.url`. Password reset refuses to fall back to headers in production.
- Files: `.env` (local) and `.env.production`. Current keys: `DATABASE_URL`, `AUTH_SECRET`, `AUTH_GITHUB_ID/SECRET`, `RESEND_API_KEY`, `EMAIL_VERIFICATION_ENABLED`, `UPSTASH_REDIS_REST_URL/TOKEN`.
- Prefer graceful behavior when a service is unconfigured (rate limit fails open). For Stripe: if keys are missing, billing actions return a friendly error, and the webhook returns 500 so Stripe retries.

**New variables:**

```bash
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...        # from `stripe listen` locally, from the Dashboard endpoint in prod
STRIPE_PRICE_ID_MONTHLY=price_...      # $8 / month
STRIPE_PRICE_ID_YEARLY=price_...       # $72 / year
# AUTH_URL (already present) is used for Checkout success/cancel and Portal return URLs
```

No publishable key is needed, because hosted Checkout is a plain redirect.

---

## 5. Architecture

```mermaid
sequenceDiagram
  participant U as User (Settings)
  participant SA as Server Action
  participant S as Stripe
  participant WH as /api/webhooks/stripe
  participant DB as Neon (User)

  U->>SA: createCheckoutSession("monthly" | "yearly")
  SA->>DB: get or create stripeCustomerId
  SA->>S: checkout.sessions.create(mode=subscription)
  SA-->>U: { url }
  U->>S: redirect to hosted Checkout, pays
  S-->>U: redirect /settings?checkout=success&session_id=cs_...
  U->>SA: (settings page) syncCheckoutSession(session_id)
  SA->>S: retrieve session + subscription
  SA->>DB: isPro=true, stripeSubscriptionId
  S->>WH: checkout.session.completed / customer.subscription.*
  WH->>S: subscriptions.retrieve(id)   (always fetch fresh state)
  WH->>DB: syncSubscription → isPro, stripeSubscriptionId
  Note over U,DB: Every auth() runs the jwt callback, which re-reads isPro from DB
```

**Status → `isPro` mapping** (one function, `isActiveSubscriptionStatus`):

| Stripe status | `isPro` | Why |
|---|---|---|
| `active`, `trialing` | ✅ | Paid / in trial |
| `past_due` | ✅ | Stripe Smart Retries are in progress. Keep access during dunning; Stripe moves the subscription to `canceled`/`unpaid` when retries run out |
| `unpaid`, `canceled`, `incomplete`, `incomplete_expired`, `paused` | ❌ | No valid payment |

Cancel-at-period-end through the Portal keeps the status `active` until the period ends, then fires `customer.subscription.deleted`, so Pro access runs to the end of the paid period automatically.

---

## 6. Files to Create

### 6.1 `src/lib/stripe.ts`: client singleton + plan config

```ts
import Stripe from "stripe";

export type BillingInterval = "monthly" | "yearly";

let client: Stripe | null = null;

/** Lazily created so a missing key doesn't crash builds or unrelated pages. */
export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  client ??= new Stripe(key, { typescript: true }); // apiVersion defaults to the SDK's pinned version
  return client;
}

export function getPriceId(interval: BillingInterval): string {
  const priceId =
    interval === "yearly" ? process.env.STRIPE_PRICE_ID_YEARLY : process.env.STRIPE_PRICE_ID_MONTHLY;
  if (!priceId) throw new Error(`Stripe price for ${interval} billing is not configured`);
  return priceId;
}

/** App origin for Checkout / Portal redirects. Never derived from request headers. */
export function getAppUrl(): string {
  const url = process.env.AUTH_URL ?? (process.env.NODE_ENV !== "production" ? "http://localhost:3000" : undefined);
  if (!url) throw new Error("AUTH_URL is not set");
  return url.replace(/\/$/, "");
}

const PRO_STATUSES: ReadonlySet<Stripe.Subscription.Status> = new Set(["active", "trialing", "past_due"]);

export function isActiveSubscriptionStatus(status: Stripe.Subscription.Status): boolean {
  return PRO_STATUSES.has(status);
}
```

> **API version note:** recent Stripe API versions (2025 "basil" and later) moved `current_period_start/end` from the Subscription onto **subscription items** (`subscription.items.data[0].current_period_end`), and moved `invoice.subscription` to `invoice.parent.subscription_details.subscription`. This plan depends on neither: it reads only `subscription.status`, `id`, `customer`, and `metadata`. If you later show "renews on …", read the item's `current_period_end`.

### 6.2 `src/lib/usage-limits.ts`: free tier limits (pure + DB helpers)

```ts
import { prisma } from "@/lib/prisma";

export const FREE_ITEM_LIMIT = 50;
export const FREE_COLLECTION_LIMIT = 3;

export const ITEM_LIMIT_ERROR = `Free plan is limited to ${FREE_ITEM_LIMIT} items. Upgrade to Pro for unlimited items.`;
export const COLLECTION_LIMIT_ERROR = `Free plan is limited to ${FREE_COLLECTION_LIMIT} collections. Upgrade to Pro for unlimited collections.`;

export function isUnderLimit(count: number, limit: number, isPro: boolean): boolean {
  return isPro || count < limit;
}

export async function canCreateItem(userId: string, isPro: boolean): Promise<boolean> {
  if (isPro) return true;
  return isUnderLimit(await prisma.item.count({ where: { userId } }), FREE_ITEM_LIMIT, false);
}

export async function canCreateCollection(userId: string, isPro: boolean): Promise<boolean> {
  if (isPro) return true;
  return isUnderLimit(await prisma.collection.count({ where: { userId } }), FREE_COLLECTION_LIMIT, false);
}
```

Unit tests (`usage-limits.test.ts`): Pro bypasses the check without querying, 49 → allowed, 50 → blocked, 2 → allowed / 3 → blocked for collections.

### 6.3 `src/lib/db/billing.ts`: billing DB helpers (owner-scoped)

```ts
import { prisma } from "@/lib/prisma";

export type BillingUser = {
  id: string;
  email: string;
  name: string | null;
  isPro: boolean;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
};

export function getBillingUser(userId: string): Promise<BillingUser | null> {
  return prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, isPro: true, stripeCustomerId: true, stripeSubscriptionId: true },
  });
}

export async function setStripeCustomerId(userId: string, stripeCustomerId: string): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { stripeCustomerId } });
}

/** Finds the user by Stripe customer, falling back to the userId stored in metadata. */
export async function findUserIdForCustomer(customerId: string, metadataUserId?: string): Promise<string | null> {
  const byCustomer = await prisma.user.findUnique({ where: { stripeCustomerId: customerId }, select: { id: true } });
  if (byCustomer) return byCustomer.id;
  if (!metadataUserId) return null;
  const byId = await prisma.user.findUnique({ where: { id: metadataUserId }, select: { id: true } });
  return byId?.id ?? null;
}

export async function updateSubscriptionState(
  userId: string,
  state: { stripeCustomerId: string; stripeSubscriptionId: string | null; isPro: boolean }
): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: state });
}
```

### 6.4 `src/lib/billing.ts`: Stripe ↔ DB sync (shared by webhook + success page)

Keep this logic in `src/lib` so it gets unit tests (route handlers and components aren't tested, per the coding standards).

```ts
import type Stripe from "stripe";
import { getStripe, isActiveSubscriptionStatus } from "@/lib/stripe";
import { findUserIdForCustomer, updateSubscriptionState } from "@/lib/db/billing";

function idOf(value: string | { id: string } | null): string | null {
  return typeof value === "string" ? value : value?.id ?? null;
}

/**
 * Writes the subscription's *current* state to the user. Always fed a freshly retrieved
 * subscription, so repeated or out-of-order webhook events converge on the right result.
 */
export async function syncSubscription(subscription: Stripe.Subscription): Promise<string | null> {
  const customerId = idOf(subscription.customer);
  if (!customerId) return null;

  const userId = await findUserIdForCustomer(customerId, subscription.metadata.userId);
  if (!userId) return null;

  const isPro = isActiveSubscriptionStatus(subscription.status);
  await updateSubscriptionState(userId, {
    stripeCustomerId: customerId,
    // Keep the id while the sub is alive (incl. past_due) so the Portal and cancel-on-delete work.
    stripeSubscriptionId: subscription.status === "canceled" || subscription.status === "incomplete_expired"
      ? null
      : subscription.id,
    isPro,
  });
  return userId;
}

export async function syncSubscriptionById(subscriptionId: string): Promise<string | null> {
  return syncSubscription(await getStripe().subscriptions.retrieve(subscriptionId));
}

export const HANDLED_EVENTS = new Set<Stripe.Event.Type>([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
]);

export async function handleStripeEvent(event: Stripe.Event): Promise<void> {
  if (!HANDLED_EVENTS.has(event.type)) return;

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    if (session.mode !== "subscription") return;
    const subscriptionId = idOf(session.subscription);
    if (subscriptionId) await syncSubscriptionById(subscriptionId);
    return;
  }

  // customer.subscription.*: re-fetch instead of trusting the (possibly stale) payload.
  const subscription = event.data.object as Stripe.Subscription;
  await syncSubscriptionById(subscription.id);
}
```

**Recurring renewals need no handler.** `invoice.paid` doesn't change status. Failed renewals move the subscription to `past_due` → `canceled`/`unpaid`, which arrives as `customer.subscription.updated`/`deleted`. Add `invoice.payment_failed` later only to send a "payment failed" email.

### 6.5 `src/app/api/webhooks/stripe/route.ts`: webhook endpoint

```ts
import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { handleStripeEvent } from "@/lib/billing";
import { getStripe } from "@/lib/stripe";

export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!signature || !secret) {
    return NextResponse.json({ success: false, error: "Missing signature" }, { status: 400 });
  }

  const body = await request.text(); // raw body is required for signature verification

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(body, signature, secret);
  } catch (error) {
    console.error("Stripe webhook signature verification failed", error);
    return NextResponse.json({ success: false, error: "Invalid signature" }, { status: 400 });
  }

  try {
    await handleStripeEvent(event);
  } catch (error) {
    console.error(`Stripe webhook ${event.type} failed`, error);
    // Non-2xx makes Stripe retry with backoff (up to 3 days in live mode).
    return NextResponse.json({ success: false, error: "Webhook handler failed" }, { status: 500 });
  }

  return NextResponse.json({ success: true, data: { received: true } });
}
```

- No `export const runtime`: the default Node runtime is required by Prisma and `stripe`.
- Not behind the proxy (not in the matcher). The signature is the authentication.
- Not rate limited. Stripe's own retries need to get through.

### 6.6 `src/actions/billing.ts`: Checkout, Portal, success sync

```ts
"use server";

import { auth } from "@/auth";
import { syncSubscription } from "@/lib/billing";
import { getBillingUser, setStripeCustomerId } from "@/lib/db/billing";
import { getAppUrl, getPriceId, getStripe, isActiveSubscriptionStatus } from "@/lib/stripe";
import { billingIntervalSchema, checkoutSessionIdSchema } from "@/lib/validations/billing";

export type BillingUrlResult = { success: true; data: { url: string } } | { success: false; error: string };
export type SyncCheckoutResult = { success: true; data: { isPro: boolean } } | { success: false; error: string };

const SIGNED_OUT = "You must be signed in";

async function getOrCreateCustomerId(user: { id: string; email: string; name: string | null; stripeCustomerId: string | null }) {
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const customer = await getStripe().customers.create(
    { email: user.email, name: user.name ?? undefined, metadata: { userId: user.id } },
    { idempotencyKey: `customer-create-${user.id}` } // double-clicks don't create two customers
  );
  await setStripeCustomerId(user.id, customer.id);
  return customer.id;
}

export async function createCheckoutSession(interval: unknown): Promise<BillingUrlResult> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: SIGNED_OUT };

  const parsed = billingIntervalSchema.safeParse(interval);
  if (!parsed.success) return { success: false, error: "Invalid billing interval" };

  try {
    const user = await getBillingUser(session.user.id);
    if (!user) return { success: false, error: SIGNED_OUT };
    if (user.isPro) return { success: false, error: "You're already on Pro" };

    const customerId = await getOrCreateCustomerId(user);
    const appUrl = getAppUrl();
    const checkout = await getStripe().checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      client_reference_id: user.id,
      line_items: [{ price: getPriceId(parsed.data), quantity: 1 }],
      subscription_data: { metadata: { userId: user.id } },
      allow_promotion_codes: true,
      success_url: `${appUrl}/settings?checkout=success&session_id={CHECKOUT_SESSION_ID}#billing`,
      cancel_url: `${appUrl}/settings?checkout=canceled#billing`,
    });
    if (!checkout.url) return { success: false, error: "Could not start checkout. Please try again." };
    return { success: true, data: { url: checkout.url } };
  } catch (error) {
    console.error(error);
    return { success: false, error: "Could not start checkout. Please try again." };
  }
}

export async function createPortalSession(): Promise<BillingUrlResult> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: SIGNED_OUT };

  try {
    const user = await getBillingUser(session.user.id);
    if (!user?.stripeCustomerId) return { success: false, error: "No billing account found" };
    const portal = await getStripe().billingPortal.sessions.create({
      customer: user.stripeCustomerId,
      return_url: `${getAppUrl()}/settings#billing`,
    });
    return { success: true, data: { url: portal.url } };
  } catch (error) {
    console.error(error);
    return { success: false, error: "Could not open billing. Please try again." };
  }
}

/** Called from the Checkout success redirect so Pro shows instantly, even before the webhook lands. */
export async function syncCheckoutSession(sessionId: unknown): Promise<SyncCheckoutResult> {
  const session = await auth();
  if (!session?.user?.id) return { success: false, error: SIGNED_OUT };

  const parsed = checkoutSessionIdSchema.safeParse(sessionId);
  if (!parsed.success) return { success: false, error: "Invalid checkout session" };

  try {
    const checkout = await getStripe().checkout.sessions.retrieve(parsed.data, { expand: ["subscription"] });
    // Only the user who started the checkout may sync it.
    if (checkout.client_reference_id !== session.user.id) {
      return { success: false, error: "Checkout session not found" };
    }
    const subscription = checkout.subscription;
    if (!subscription || typeof subscription === "string") return { success: true, data: { isPro: false } };
    await syncSubscription(subscription);
    return { success: true, data: { isPro: isActiveSubscriptionStatus(subscription.status) } };
  } catch (error) {
    console.error(error);
    return { success: false, error: "Could not confirm your payment yet. Refresh in a moment." };
  }
}
```

The settings page calls `syncCheckoutSession` server-side during render (see §7.6). Because the `jwt` callback re-reads `isPro` on every `auth()`, a `redirect("/settings#billing")` straight after the sync makes the badge and limits update in the same navigation.

### 6.7 `src/lib/validations/billing.ts`

```ts
import { z } from "zod";

export const BILLING_INTERVALS = ["monthly", "yearly"] as const;
export const billingIntervalSchema = z.enum(BILLING_INTERVALS);
export const checkoutSessionIdSchema = z.string().regex(/^cs_(test|live)_[A-Za-z0-9]+$/, "Invalid checkout session");
```

### 6.8 `src/components/settings/billing-section.tsx` (client)

Props: `isPro`, `itemCount`, `collectionCount`, `hasBillingAccount`, and optionally `defaultInterval` (from `?upgrade=yearly`).

- **Free:** "Free plan · 12 / 50 items · 2 / 3 collections". A Monthly/Yearly segmented toggle (reuse the visual from `pricing-cards.tsx`) and an "Upgrade to Pro — $8/mo" or "$72/yr (save 25%)" button. On click: `useTransition` → `createCheckoutSession(interval)` → `window.location.assign(result.data.url)`, or `toast.error(result.error)`.
- **Pro:** a "Pro" badge, "Unlimited items and collections", and a "Manage subscription" button → `createPortalSession()` → `window.location.assign(url)`. The Portal handles plan switching, cancellation, invoices, and card updates.
- Pending state: "Redirecting…", button disabled.

Constants: put `PRO_PRICES = { monthly: 8, yearly: 72 }` in `src/lib/stripe.ts` or reuse `PRICING_PLANS` from `src/lib/homepage.ts`. **Prefer reusing `PRICING_PLANS`** so the display price is defined in one place. The real charged amount always comes from the Stripe Price.

### 6.9 `src/components/shared/upgrade-prompt.tsx` (optional, small)

A helper for limit errors: `toast.error(error, { action: { label: "Upgrade", onClick: () => router.push("/settings#billing") } })`. Use it in `create-item-dialog.tsx` and `create-collection-dialog.tsx` when the error matches `ITEM_LIMIT_ERROR` / `COLLECTION_LIMIT_ERROR`. Better: return a machine-readable `code: "LIMIT_REACHED"` in the result (see §7.3).

### 6.10 Tests to create

| File | Covers |
|---|---|
| `src/lib/stripe.test.ts` | `getPriceId` (monthly/yearly/missing env via `vi.stubEnv`), `getAppUrl` (trailing slash, prod without `AUTH_URL` throws), `isActiveSubscriptionStatus` table |
| `src/lib/usage-limits.test.ts` | Limits, Pro bypass doesn't call Prisma |
| `src/lib/db/billing.test.ts` | `findUserIdForCustomer` (customer hit, metadata fallback, none), `updateSubscriptionState` args |
| `src/lib/billing.test.ts` | `syncSubscription` per status (active → Pro, past_due → Pro, canceled → not Pro + id null, unknown customer → no write), `handleStripeEvent` (ignores unhandled types, skips non-subscription checkout, re-fetches on `customer.subscription.updated`) with mocked `getStripe` |
| `src/lib/validations/billing.test.ts` | Interval enum, session id regex |
| `src/actions/billing.test.ts` | Each action: signed out, invalid input, already Pro, creates customer once (reuses existing), builds URLs from `AUTH_URL`, Stripe throws → friendly error, `syncCheckoutSession` rejects another user's `client_reference_id` |

Mock `@/lib/stripe` (or `stripe`) with `vi.mock`. Never hit Stripe.

---

## 7. Files to Modify

### 7.1 `package.json`

```bash
npm install stripe
```

Only the server SDK. No `@stripe/stripe-js` (hosted Checkout redirect).

### 7.2 Auth: sync `isPro` into the session

**`src/auth.ts`:** widen the per-request lookup (one query, as today):

```ts
type TokenUserState = { passwordChangedAt: number | null; isPro: boolean };

/** JWT-relevant user state, or `undefined` if the user no longer exists. */
async function getTokenUserState(userId: string): Promise<TokenUserState | undefined> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordChangedAt: true, isPro: true },
  });
  if (!user) return undefined;
  return { passwordChangedAt: user.passwordChangedAt?.getTime() ?? null, isPro: user.isPro };
}

// in callbacks:
async jwt({ token, user }) {
  if (user?.id) {
    const state = await getTokenUserState(user.id);
    token.id = user.id;
    token.passwordChangedAt = state?.passwordChangedAt ?? null;
    token.isPro = state?.isPro ?? false;
    return token;
  }
  if (typeof token.id !== "string") return token;

  const state = await getTokenUserState(token.id);
  if (!state || state.passwordChangedAt !== (token.passwordChangedAt ?? null)) return null;

  // Always re-sync from the DB so Stripe webhook updates show up on the next request
  // (more reliable than trigger === "update").
  token.isPro = state.isPro;
  return token;
},
```

**`src/auth.config.ts`:** copy it to the session (edge-safe; reads only the token):

```ts
session({ session, token }) {
  if (token.id) session.user.id = token.id as string;
  session.user.isPro = token.isPro === true;
  return session;
},
```

**`src/types/next-auth.d.ts`:**

```ts
interface Session {
  user: { id: string; isPro: boolean } & DefaultSession["user"];
}
interface JWT {
  id?: string;
  passwordChangedAt?: number | null;
  isPro?: boolean;
}
```

> In the proxy (edge-style `auth` wrapper) `req.auth.user.isPro` is also available, but **don't gate on it there**. Always gate in actions and route handlers with `session.user.isPro`, which comes fresh from the DB through the Node `jwt` callback.

**Tests:** if a `src/auth` test exists, extend it. Otherwise skip, since `auth.ts` isn't an action or utility.

### 7.3 `src/actions/items.ts`: enforce the item limit

```ts
import { canCreateItem, ITEM_LIMIT_ERROR } from "@/lib/usage-limits";

export type CreateItemResult =
  | { success: true; data: ItemDetail }
  | { success: false; error: string; code?: "LIMIT_REACHED" };

// inside createItem, after validation, inside try:
if (!(await canCreateItem(session.user.id, session.user.isPro))) {
  return { success: false, error: ITEM_LIMIT_ERROR, code: "LIMIT_REACHED" };
}
```

`updateItem`, `deleteItem`, and the toggles stay unchanged.
**Tests:** add cases to `items.test.ts`: free at 50 → blocked with `LIMIT_REACHED` and `createItemInDb` not called; free at 49 → created; Pro at 500 → created without a count query. Mock `@/lib/usage-limits`, or `prisma.item.count`, with the session mock returning `isPro`.

### 7.4 `src/actions/collections.ts`: enforce the collection limit

Same pattern in `createCollection` with `canCreateCollection` / `COLLECTION_LIMIT_ERROR`. Add tests to `collections.test.ts`.

### 7.5 `src/actions/profile.ts`: cancel the subscription on account delete

Before the DB transaction in `deleteAccount`:

```ts
import { getStripe } from "@/lib/stripe";

const billing = await prisma.user.findUnique({
  where: { id: userId },
  select: { stripeSubscriptionId: true },
});
if (billing?.stripeSubscriptionId) {
  try {
    await getStripe().subscriptions.cancel(billing.stripeSubscriptionId);
  } catch (error) {
    console.error(error);
    return { success: false, error: "Could not cancel your subscription. Please try again or cancel it in billing first." };
  }
}
```

Fail closed: never delete the user while they're still being billed. Keep the Stripe Customer for invoices and tax records. The webhook for that `customer.subscription.deleted` will find no user and no-op, which is fine.
**Tests:** `profile.test.ts`: cancels before deleting, aborts when Stripe throws, skips Stripe when there's no subscription.

### 7.6 `src/app/settings/page.tsx`: Billing section + success sync

```tsx
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string; session_id?: string; upgrade?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/settings");
  const { checkout, session_id: checkoutSessionId, upgrade } = await searchParams;

  if (checkout === "success" && checkoutSessionId) {
    await syncCheckoutSession(checkoutSessionId);       // idempotent; webhook does the same
    redirect("/settings?checkout=done#billing");          // drop session_id; jwt re-reads isPro
  }

  const [user, billing, usage] = await Promise.all([
    getProfileUser(session.user.id),
    getBillingUser(session.user.id),
    getUserUsageStats(session.user.id),
  ]);
  ...
  <section id="billing" className="space-y-4 scroll-mt-20">
    <h2 className="text-base font-semibold">Billing</h2>
    <BillingSection
      isPro={billing.isPro}
      hasBillingAccount={!!billing.stripeCustomerId}
      itemCount={usage.totalItems}
      collectionCount={usage.totalCollections}
      defaultInterval={upgrade === "yearly" ? "yearly" : "monthly"}
      checkoutStatus={checkout}   // "done" → success toast, "canceled" → info toast (client useEffect, once)
    />
  </section>
```

Order the sections: Editor Preferences → **Billing** → Account. Update the subtitle to "Manage your editor, plan, and account".

### 7.7 `src/lib/homepage.ts`: point upgrade CTAs at billing

- Signed-in `plans.pro.href` → `/settings?upgrade=monthly#billing`. Optionally let `pricing-cards.tsx` append the chosen interval (`?upgrade=yearly`).
- Signed-out: keep `/register`, or `/register?callbackUrl=/settings%23billing` if registration supports it.
- Remove the comment "Stripe isn't built yet".
- Update `homepage.test.ts`.

### 7.8 Small UI touches (optional, keep minimal)

- `src/components/layout/user-menu.tsx`: show a "PRO" badge next to the name when `isPro`. Pass `isPro` from the dashboard layout through `getSidebarUser` (add `isPro` to its `select` and `SidebarUser` type).
- `src/components/profile/usage-stats.tsx`: show "x / 50" for free users.
- `create-item-dialog.tsx` / `create-collection-dialog.tsx`: on `code === "LIMIT_REACHED"`, show the toast with an "Upgrade" action linking to `/settings#billing`.

### 7.9 Env files and docs

- `.env` and `.env.production`: add the four `STRIPE_*` keys (test keys locally; live keys only in Vercel production).
- `context/project-overview.md`: tick "Stripe billing + upgrade flow" and "Free tier limits enforced" when done.
- `context/current-feature.md`: history entry, per the workflow.

### 7.10 Not modified

- `prisma/schema.prisma`: no migration.
- `src/proxy.ts`: the webhook stays outside the matcher on purpose.

---

## 8. Stripe Dashboard Setup

Do everything in **Test mode** first, then repeat in Live mode.

1. **Account:** create or sign in to the Stripe account. Set business name "DevStash", support email, and statement descriptor (e.g. `DEVSTASH`).
2. **Product:** *Product catalog → Add product*
   - Name: **DevStash Pro**. Description: "Unlimited items & collections, AI features, file uploads, custom types, export."
   - Price 1: **$8.00 USD**, Recurring, **Monthly** → copy `price_…` → `STRIPE_PRICE_ID_MONTHLY`
   - Price 2: **$72.00 USD**, Recurring, **Yearly** → copy `price_…` → `STRIPE_PRICE_ID_YEARLY`
   - (Optional) set lookup keys `pro_monthly` / `pro_yearly` for later.
3. **API keys:** *Developers → API keys* → copy the **Secret key** → `STRIPE_SECRET_KEY`. Optionally create a **restricted key** with write access to Customers, Checkout Sessions, Subscriptions, and Customer Portal.
4. **Customer Portal:** *Settings → Billing → Customer portal*
   - Allow: update payment method, view invoice history, **cancel subscription** (mode: *at end of billing period*), **switch plans** between the two Pro prices (proration on).
   - Set the default return URL to `https://<domain>/settings#billing`.
   - **Save.** The Portal API errors until the configuration has been saved once in each mode.
5. **Checkout settings:** *Settings → Checkout*: brand color and logo. Optional: enable Stripe Tax / automatic tax and promotion codes (the code passes `allow_promotion_codes: true`).
6. **Emails:** *Settings → Customer emails*: enable successful payment receipts and failed payment notifications.
7. **Subscription and dunning settings:** *Settings → Billing → Subscriptions and emails*: Smart Retries on. When all retries fail → **cancel the subscription** (this gives `customer.subscription.deleted` → Pro removed).
8. **Webhook endpoint (production):** *Developers → Webhooks → Add endpoint*
   - URL: `https://<production-domain>/api/webhooks/stripe`
   - Events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`
   - Copy the **Signing secret** → `STRIPE_WEBHOOK_SECRET` in Vercel (production).
9. **Local webhooks (Stripe CLI):**
   ```bash
   stripe login
   stripe listen --forward-to localhost:3000/api/webhooks/stripe
   # prints whsec_... → put in .env as STRIPE_WEBHOOK_SECRET (this differs from the Dashboard secret)
   ```
10. **Vercel:** add all `STRIPE_*` vars to Production (live) and Preview (test) environments. **Pushing `master` auto-deploys production**, so add the env vars *before* merging.
11. **Go-live:** switch to Live mode, repeat steps 2–8 with live keys and new price IDs, and run one real $8 purchase, then refund it.

---

## 9. Testing Checklist

### Unit (Vitest, `npm test`)
- [ ] `stripe.test.ts`: price lookup, app URL, status mapping
- [ ] `usage-limits.test.ts`: boundaries 49/50 and 2/3, Pro bypass
- [ ] `db/billing.test.ts`: customer lookup with metadata fallback, update args
- [ ] `billing.test.ts`: `syncSubscription` for each status, `handleStripeEvent` routing and re-fetch, unknown customer is a no-op
- [ ] `validations/billing.test.ts`
- [ ] `actions/billing.test.ts`: auth, validation, already Pro, customer reuse, URLs, Stripe errors, cross-user session rejected
- [ ] `items.test.ts` / `collections.test.ts`: limit enforced for free, bypassed for Pro
- [ ] `profile.test.ts`: subscription cancelled before account delete; delete aborted on Stripe error
- [ ] `homepage.test.ts`: updated Pro links

### Manual: local with Stripe CLI (test mode)
- [ ] `stripe listen` running, and `npm run dev`
- [ ] Free user: Settings shows "Free · n / 50 items · n / 3 collections" and the Upgrade buttons
- [ ] Upgrade monthly → Checkout shows **$8.00/month** → pay with `4242 4242 4242 4242` → back on `/settings`: Pro badge shows immediately, success toast, `session_id` removed from the URL
- [ ] CLI log shows `checkout.session.completed` + `customer.subscription.created` → 200
- [ ] DB (development branch): `isPro = true`, `stripeCustomerId` and `stripeSubscriptionId` set
- [ ] Upgrade yearly with a second user → **$72.00/year**
- [ ] Reload the page or open a new tab → still Pro (jwt re-sync)
- [ ] Cancel Checkout → back with the "canceled" toast, still Free
- [ ] Card `4000 0000 0000 9995` (declined) → Checkout shows the error, user stays Free
- [ ] Card `4000 0025 0000 3155` (3DS) → completes after the challenge
- [ ] Manage subscription → Portal opens → switch monthly↔yearly → `customer.subscription.updated` → still Pro
- [ ] Portal → cancel at period end → still Pro (status `active`, `cancel_at_period_end`)
- [ ] `stripe subscriptions cancel sub_…` (immediate) → `customer.subscription.deleted` → `isPro = false` → reload shows Free
- [ ] Stop `stripe listen`, complete a checkout → success page still flips Pro (sync path). Restart the CLI → the webhook delivers late → no change, no error (idempotent)
- [ ] `stripe events resend evt_…` for an old `updated` event → state still correct (re-fetch)
- [ ] Webhook with a bad signature (`curl -X POST …/api/webhooks/stripe -d '{}'`) → 400
- [ ] Free user with 50 items → New Item → limit toast with Upgrade action. Same at 3 collections
- [ ] Over-limit free user (demo user: 17 items / 5 collections) → can edit and delete, can't create a collection
- [ ] Pro user → can create the 51st item and 4th collection
- [ ] Downgraded user above limits → data intact, creation blocked
- [ ] Already Pro → calling `createCheckoutSession` returns "You're already on Pro"
- [ ] Delete account as a Pro user → subscription canceled in Stripe, user deleted, customer kept
- [ ] Double-click Upgrade → only one Stripe Customer created
- [ ] Homepage (signed in) → "Upgrade to Pro" → `/settings#billing` with the matching interval
- [ ] Mobile 375px: Billing section stacks, 44px touch targets

### Build & deploy
- [ ] `npm run lint`, `npm test`, `npm run build` pass. The build must not need `STRIPE_SECRET_KEY` (lazy `getStripe()`)
- [ ] Vercel env vars set before pushing `master`
- [ ] Production webhook endpoint shows successful deliveries after the first live purchase

---

## 10. Implementation Order

Each step can be committed separately. Steps 1–4 deliver free limits with no Stripe dependency.

1. **Session `isPro` sync.** Change `auth.ts` (`getTokenUserState`), `auth.config.ts` (session), and `next-auth.d.ts`. Verify by toggling `isPro` with SQL on the development branch and reloading.
2. **Plan limits lib.** Add `src/lib/usage-limits.ts` with tests.
3. **Enforce limits.** Change `createItem` / `createCollection` (+ `code: "LIMIT_REACHED"`), add tests, and the dialog toasts with an Upgrade action.
4. **Usage display.** Show "x / 50" in Settings (a Billing section skeleton with plan and usage, button disabled) and optionally on Profile.
5. **Stripe setup.** `npm install stripe`, set up the Dashboard in test mode (§8 steps 1–7), add env vars, and `src/lib/stripe.ts` with tests.
6. **Sync core.** Add `src/lib/db/billing.ts` and `src/lib/billing.ts`, with tests.
7. **Webhook route.** Add `src/app/api/webhooks/stripe/route.ts` and verify with `stripe listen` + `stripe trigger checkout.session.completed`.
8. **Billing actions.** Add `src/actions/billing.ts` and `src/lib/validations/billing.ts`, with tests.
9. **Billing UI.** Add `BillingSection` with checkout and portal buttons, the success-page sync and redirect in `settings/page.tsx`, and toasts.
10. **Account deletion.** Cancel the subscription in `deleteAccount`, with tests.
11. **Entry points.** Change the homepage Pro links (`?upgrade=` interval) and add the user menu PRO badge.
12. **Full manual checklist** (§9), then lint, test, and build.
13. **Production rollout.** Live-mode product and prices, Portal, and webhook endpoint. Set Vercel env vars, merge `master`, do one live purchase and refund it.

Suggested branches: `feature/free-tier-limits` (steps 1–4), then `feature/stripe-billing` (steps 5–13). Or one `feature/stripe-billing` branch if you prefer.

---

## 11. Risks & Open Questions

| Topic | Note / decision needed |
|---|---|
| `past_due` keeps Pro | Recommended (grace period during retries). Change `PRO_STATUSES` if you want an immediate cut-off. |
| Webhook vs success-page race | Both paths call the same idempotent `syncSubscription` with fresh Stripe data, so whichever arrives last writes the same result. |
| Demo user over limits | The demo account (17 items / 5 collections) can't create collections on Free. Either set `isPro = true` for `demo@devstash.io` in the seed, or accept it as a showcase of the limit. |
| `isPro` in the JWT on the edge | `auth.config.ts` only copies the token. The fresh value comes from the Node `jwt` callback. Server actions run in Node, so `session.user.isPro` is current there. |
| Cancel-at-period-end display | Not stored. If you want "Pro until Jan 3" in Settings, fetch the subscription live (`items.data[0].current_period_end`, `cancel_at_period_end`) or add two columns later. |
| Taxes / VAT | Not covered. Enable Stripe Tax and `automatic_tax: { enabled: true }` plus `customer_update: { address: "auto" }` in Checkout if selling to the EU. |
| Free "images only" uploads | Applies once R2 uploads exist. Gate in `/api/upload` with `session.user.isPro` or the image MIME type. |
| Pre-existing bug spotted | `getItemTypesWithCounts()` (sidebar type counts) counts **all users'** items, unlike `getUserUsageStats`. Not billing related, but it will show wrong counts next to new usage numbers. Worth a separate fix. |
