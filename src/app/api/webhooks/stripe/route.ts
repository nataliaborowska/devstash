import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { handleStripeEvent } from "@/lib/billing";
import { getStripe } from "@/lib/stripe";

// The Stripe signature authenticates this route, so it's deliberately outside the proxy matcher.
export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!signature || !secret) {
    return NextResponse.json({ success: false, error: "Missing signature" }, { status: 400 });
  }

  // The raw body is required for signature verification.
  const body = await request.text();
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
    // A 500 makes Stripe retry the delivery.
    console.error(`Stripe webhook handler failed for ${event.type} (${event.id})`, error);
    return NextResponse.json({ success: false, error: "Webhook handler failed" }, { status: 500 });
  }

  return NextResponse.json({ success: true, data: { received: true } });
}
