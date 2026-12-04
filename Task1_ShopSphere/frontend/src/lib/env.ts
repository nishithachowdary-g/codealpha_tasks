const rawApiBase = import.meta.env.VITE_API_BASE_URL as string | undefined;
const rawStripePublishableKey = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY as string | undefined;

const cleanedStripeKey = rawStripePublishableKey?.trim() ?? "";
const isStripeLiveKey = cleanedStripeKey.startsWith("pk_live_");
const isStripePlaceholder =
  cleanedStripeKey.length === 0 || cleanedStripeKey.endsWith("replace_me");
const stripePublishableKey =
  !isStripeLiveKey && !isStripePlaceholder && cleanedStripeKey.startsWith("pk_test_")
    ? cleanedStripeKey
    : "";

export const env = {
  apiBaseUrl: (rawApiBase && rawApiBase.trim().length > 0 ? rawApiBase : "/api/v1").replace(
    /\/+$/,
    "",
  ),
  stripePublishableKey,
  isStripeLiveKeyConfigured: isStripeLiveKey,
} as const;
