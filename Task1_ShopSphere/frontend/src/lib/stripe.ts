import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { env } from "@/lib/env";

let cachedKey: string | null = null;
let cachedStripePromise: Promise<Stripe | null> | null = null;

/** Lazily load Stripe.js once per validated test-mode publishable key. */
export function getStripePromise(): Promise<Stripe | null> | null {
  if (!env.stripePublishableKey) {
    return null;
  }
  if (cachedKey !== env.stripePublishableKey || !cachedStripePromise) {
    cachedKey = env.stripePublishableKey;
    cachedStripePromise = loadStripe(env.stripePublishableKey);
  }
  return cachedStripePromise;
}
