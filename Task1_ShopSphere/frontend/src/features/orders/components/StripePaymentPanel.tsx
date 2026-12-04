import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import type { Appearance } from "@stripe/stripe-js";
import { AlertCircle, Clock, CreditCard, Lock, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { env } from "@/lib/env";
import { formatPrice } from "@/lib/formatters";
import { getStripePromise } from "@/lib/stripe";

const STRIPE_APPEARANCE: Appearance = {
  theme: "stripe",
  variables: {
    colorPrimary: "#1c3d32",
    colorBackground: "#ffffff",
    colorText: "#141413",
    colorDanger: "#a63a3a",
    fontFamily: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
    borderRadius: "2px",
  },
};

interface StripePaymentPanelProps {
  orderNumber: string;
  totalAmount: string;
  providerReference: string;
  clientSecret: string;
  initialRedirectStatus: string | null;
  isAwaitingWebhook: boolean;
  webhookPollExhausted: boolean;
  isRefreshingOrder: boolean;
  onPaymentSubmitted: () => void;
  onRefreshStatus: () => void;
}

interface StripeCheckoutFormProps {
  orderNumber: string;
  totalAmount: string;
  providerReference: string;
  initialError: string | null;
  onPaymentSubmitted: () => void;
}

function StripeCheckoutForm({
  orderNumber,
  totalAmount,
  providerReference,
  initialError,
  onPaymentSubmitted,
}: StripeCheckoutFormProps) {
  const stripe = useStripe();
  const elements = useElements();
  const [isElementReady, setIsElementReady] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [elementLoadError, setElementLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(initialError);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!stripe || !elements || !isElementReady || isSubmitting) {
      return;
    }

    setFormError(null);
    setIsSubmitting(true);

    try {
      const returnUrl = `${window.location.origin}/orders/${encodeURIComponent(orderNumber)}`;
      const result = await stripe.confirmPayment({
        elements,
        confirmParams: {
          return_url: returnUrl,
        },
        redirect: "if_required",
      });

      if (result.error) {
        setFormError(
          result.error.message ||
            "Payment confirmation failed. Please check your payment details and try again.",
        );
        return;
      }

      const intentStatus = result.paymentIntent?.status;
      if (
        intentStatus === "succeeded" ||
        intentStatus === "processing" ||
        intentStatus === "requires_capture"
      ) {
        onPaymentSubmitted();
        return;
      }

      if (intentStatus === "requires_payment_method") {
        setFormError("Payment was not authorized. Please enter another payment method.");
        return;
      }

      setFormError(
        "Additional authentication is required or payment was not completed. Please try again.",
      );
    } catch {
      setFormError(
        "Unable to confirm payment with Stripe right now. Please refresh order status or try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="rounded-sm border border-bronze/35 bg-surface p-6">
      <div className="flex items-start gap-3">
        <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-forest" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-ink">Complete Payment (Stripe Test Mode)</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Order total <span className="font-semibold text-ink">{formatPrice(totalAmount)}</span>{" "}
            &middot; Intent <span className="font-mono">{providerReference}</span>. Enter Stripe
            test card details below. Your order is marked paid only after verified server webhook
            confirmation.
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
            {!isElementReady && !elementLoadError && (
              <div aria-label="Loading payment form" className="space-y-2.5">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            )}

            {elementLoadError && (
              <p
                role="alert"
                className="rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/[0.05] px-3 py-2 text-xs text-[#A63A3A]"
              >
                {elementLoadError}
              </p>
            )}

            <div className={isElementReady ? "block" : "sr-only"}>
              <PaymentElement
                onReady={() => setIsElementReady(true)}
                onLoadError={() =>
                  setElementLoadError(
                    "Could not load the Stripe payment form. Please refresh the page and try again.",
                  )
                }
              />
            </div>

            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/[0.05] px-3 py-2 text-xs text-[#A63A3A]"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <Button
                type="submit"
                size="md"
                disabled={
                  !stripe ||
                  !elements ||
                  !isElementReady ||
                  Boolean(elementLoadError) ||
                  isSubmitting
                }
              >
                <Lock className="h-3.5 w-3.5" />
                {isSubmitting ? "Confirming Payment..." : `Pay ${formatPrice(totalAmount)}`}
              </Button>
              <span className="text-[11px] text-muted">
                Test mode only &middot; Server webhook authoritative
              </span>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

export function StripePaymentPanel({
  orderNumber,
  totalAmount,
  providerReference,
  clientSecret,
  initialRedirectStatus,
  isAwaitingWebhook,
  webhookPollExhausted,
  isRefreshingOrder,
  onPaymentSubmitted,
  onRefreshStatus,
}: StripePaymentPanelProps) {
  const stripePromise = useMemo(() => getStripePromise(), []);
  const [stripeLoadFailed, setStripeLoadFailed] = useState(false);

  useEffect(() => {
    if (!stripePromise) return;
    let active = true;
    stripePromise
      .then((instance) => {
        if (active && !instance) {
          setStripeLoadFailed(true);
        }
      })
      .catch(() => {
        if (active) {
          setStripeLoadFailed(true);
        }
      });
    return () => {
      active = false;
    };
  }, [stripePromise]);

  if (isAwaitingWebhook) {
    return (
      <div className="rounded-sm border border-bronze/35 bg-bronze-soft p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-bronze" />
            <div>
              <h2 className="text-sm font-semibold text-ink">
                {webhookPollExhausted
                  ? "Payment Submitted — Verification Still Pending"
                  : "Payment Submitted — Awaiting Webhook Verification"}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Stripe accepted your payment submission for intent{" "}
                <span className="font-mono">{providerReference}</span>.{" "}
                {webhookPollExhausted
                  ? "Your payment has not failed, but server webhook confirmation has not arrived yet. Click below to check the latest order status."
                  : "ShopSphere confirms orders strictly via signed Stripe webhooks and is checking your order status now."}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isRefreshingOrder}
            onClick={onRefreshStatus}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingOrder ? "animate-spin" : ""}`} />
            {isRefreshingOrder ? "Checking Status..." : "Refresh Order Status"}
          </Button>
        </div>
      </div>
    );
  }

  if (!stripePromise) {
    return (
      <div
        role="alert"
        className="flex items-start gap-3 rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/[0.05] p-5"
      >
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#A63A3A]" />
        <div>
          <h2 className="text-sm font-semibold text-ink">Stripe Checkout Unavailable</h2>
          <p className="mt-1 text-xs text-muted">
            {env.isStripeLiveKeyConfigured
              ? "Live Stripe publishable keys are disabled. Configure a Stripe Test Mode key (pk_test_...) in VITE_STRIPE_PUBLISHABLE_KEY."
              : "Stripe Test Mode publishable key (VITE_STRIPE_PUBLISHABLE_KEY) is not configured for this frontend build."}
          </p>
        </div>
      </div>
    );
  }

  if (stripeLoadFailed) {
    return (
      <div
        role="alert"
        className="flex items-start gap-3 rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/[0.05] p-5"
      >
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#A63A3A]" />
        <div>
          <h2 className="text-sm font-semibold text-ink">Unable to Load Stripe Checkout</h2>
          <p className="mt-1 text-xs text-muted">
            Stripe.js could not initialize in your browser. Disable any script blockers for Stripe
            and refresh this page to complete your payment.
          </p>
        </div>
      </div>
    );
  }

  const initialError =
    initialRedirectStatus === "failed" || initialRedirectStatus === "requires_payment_method"
      ? "Your previous payment attempt could not be authorized. Please review your payment details and try again."
      : null;

  return (
    <Elements stripe={stripePromise} options={{ clientSecret, appearance: STRIPE_APPEARANCE }}>
      <StripeCheckoutForm
        orderNumber={orderNumber}
        totalAmount={totalAmount}
        providerReference={providerReference}
        initialError={initialError}
        onPaymentSubmitted={onPaymentSubmitted}
      />
    </Elements>
  );
}
