import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, MapPin, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { invalidateInventoryQueries } from "@/app/queryClient";
import { Button } from "@/components/ui/Button";
import { buttonClasses } from "@/components/ui/buttonStyles";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorFallback } from "@/components/ui/ErrorFallback";
import { Skeleton } from "@/components/ui/Skeleton";
import { createAddress, fetchAddresses } from "@/features/auth/api/authApi";
import { useAuth } from "@/features/auth/context/useAuth";
import { useBag } from "@/features/bag/context/useBag";
import { createOrder, previewCheckout } from "@/features/orders/api/ordersApi";
import { ApiError } from "@/lib/apiClient";
import { formatPrice } from "@/lib/formatters";
import type { PaymentProvider, ShippingAddressInput } from "@/types/api";

export function CheckoutPage() {
  const { user, isInitializing } = useAuth();
  const { items, isSyncing, refreshBag } = useBag();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [idempotencyKey] = useState(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `ss-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );

  const [addressChoice, setAddressChoice] = useState<string | null>(null);
  const [saveNewAddress, setSaveNewAddress] = useState(true);
  const [paymentProvider, setPaymentProvider] =
    useState<PaymentProvider>("sandbox_simulator");
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [line1, setLine1] = useState("");
  const [line2, setLine2] = useState("");
  const [city, setCity] = useState("");
  const [stateRegion, setStateRegion] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [country, setCountry] = useState("US");

  const addressesQuery = useQuery({
    queryKey: ["auth", "addresses"],
    queryFn: fetchAddresses,
    enabled: Boolean(user),
  });

  const previewQuery = useQuery({
    queryKey: ["checkout", "preview", user?.id, items.map((i) => `${i.variantId}:${i.quantity}`)],
    queryFn: previewCheckout,
    enabled: Boolean(user) && items.length > 0 && !isSyncing,
  });

  const preview = previewQuery.data;
  const sandboxEnabled = preview?.payment_options.sandbox_simulator_enabled ?? false;
  const stripeConfigured = preview?.payment_options.stripe_test_configured ?? false;
  const effectiveProvider: PaymentProvider | null =
    paymentProvider === "sandbox_simulator" && sandboxEnabled
      ? "sandbox_simulator"
      : stripeConfigured
        ? "stripe_sandbox"
        : sandboxEnabled
          ? "sandbox_simulator"
          : null;
  const noPaymentProviderReady = Boolean(preview) && effectiveProvider === null;

  const orderMutation = useMutation({
    mutationFn: async (shippingAddress: ShippingAddressInput) => {
      if (!effectiveProvider) {
        throw new Error("No payment provider is configured for this environment.");
      }
      if (effectiveChoice === "new" && saveNewAddress) {
        await createAddress({
          label: "Checkout",
          ...shippingAddress,
          is_default: (addressesQuery.data?.length ?? 0) === 0,
        });
        await queryClient.invalidateQueries({ queryKey: ["auth", "addresses"] });
      }
      return createOrder(
        {
          shipping_address: shippingAddress,
          payment_provider: effectiveProvider,
        },
        idempotencyKey,
      );
    },
    onSuccess: async (order) => {
      await Promise.all([
        refreshBag(),
        queryClient.invalidateQueries({ queryKey: ["orders"] }),
        invalidateInventoryQueries(queryClient),
      ]);
      navigate(`/orders/${encodeURIComponent(order.order_number)}`);
    },
    onError: (err) => {
      setSubmitError(err instanceof ApiError ? err.message : "Could not complete checkout.");
    },
  });

  if (isInitializing) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-14 text-sm text-muted">
        Preparing checkout...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-stone text-forest">
          <Lock className="h-5 w-5" />
        </div>
        <h1 className="font-serif text-4xl text-ink">Sign in to Checkout</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Your guest bag items will merge automatically into your account when you sign in.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link to="/login?next=%2Fcheckout" className={buttonClasses()}>
            Sign In &amp; Continue
          </Link>
          <Link
            to="/register?next=%2Fcheckout"
            className={buttonClasses({ variant: "outline" })}
          >
            Create Account
          </Link>
        </div>
      </div>
    );
  }

  if (!isSyncing && items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Your bag is empty"
          description="Add objects from the collection before proceeding to checkout."
          action={
            <Link to="/products" className={buttonClasses({ variant: "outline" })}>
              Browse Collection
            </Link>
          }
        />
      </div>
    );
  }

  const savedAddresses = addressesQuery.data ?? [];
  const defaultAddress =
    savedAddresses.find((a) => a.is_default) ?? savedAddresses[0] ?? null;
  const effectiveChoice =
    addressChoice ?? (defaultAddress ? defaultAddress.id : "new");
  const selectedSaved = savedAddresses.find((a) => a.id === effectiveChoice) ?? null;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);

    if (selectedSaved) {
      orderMutation.mutate({
        full_name: selectedSaved.full_name,
        phone: selectedSaved.phone,
        line1: selectedSaved.line1,
        line2: selectedSaved.line2,
        city: selectedSaved.city,
        state: selectedSaved.state,
        postal_code: selectedSaved.postal_code,
        country: selectedSaved.country,
      });
      return;
    }

    orderMutation.mutate({
      full_name: (fullName || user.full_name).trim(),
      phone: (phone || user.phone || "555-0100").trim(),
      line1: line1.trim(),
      line2: line2.trim(),
      city: city.trim(),
      state: stateRegion.trim(),
      postal_code: postalCode.trim(),
      country: country.trim().toUpperCase(),
    });
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <div className="border-b border-border pb-6">
        <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">Checkout</p>
        <h1 className="mt-2 font-serif text-4xl text-ink sm:text-5xl">
          Shipping &amp; Payment
        </h1>
      </div>

      <form onSubmit={handleSubmit} className="mt-10 grid gap-10 lg:grid-cols-12">
        {/* Left: Shipping + Payment */}
        <div className="space-y-8 lg:col-span-7">
          {/* Shipping Address */}
          <section className="rounded-sm border border-border bg-surface p-6">
            <h2 className="font-serif text-2xl text-ink">1. Shipping Destination</h2>

            {savedAddresses.length > 0 && (
              <div className="mt-4 space-y-3">
                {savedAddresses.map((addr) => (
                  <label
                    key={addr.id}
                    className={`flex items-start gap-3 rounded-sm border p-4 cursor-pointer transition-colors ${
                      effectiveChoice === addr.id
                        ? "border-forest bg-forest/[0.04]"
                        : "border-border hover:border-ink"
                    }`}
                  >
                    <input
                      type="radio"
                      name="shipping_choice"
                      checked={effectiveChoice === addr.id}
                      onChange={() => setAddressChoice(addr.id)}
                      className="mt-1 accent-forest"
                    />
                    <div className="text-sm">
                      <p className="font-medium text-ink">
                        {addr.label} — {addr.full_name}
                      </p>
                      <p className="text-muted">
                        {addr.line1}
                        {addr.line2 ? `, ${addr.line2}` : ""}, {addr.city}, {addr.state}{" "}
                        {addr.postal_code} ({addr.country})
                      </p>
                    </div>
                  </label>
                ))}

                <label
                  className={`flex items-center gap-3 rounded-sm border p-4 cursor-pointer transition-colors ${
                    effectiveChoice === "new"
                      ? "border-forest bg-forest/[0.04]"
                      : "border-border hover:border-ink"
                  }`}
                >
                  <input
                    type="radio"
                    name="shipping_choice"
                    checked={effectiveChoice === "new"}
                    onChange={() => setAddressChoice("new")}
                    className="accent-forest"
                  />
                  <span className="inline-flex items-center gap-2 text-sm font-medium text-ink">
                    <MapPin className="h-4 w-4 text-bronze" />
                    Ship to a different address
                  </span>
                </label>
              </div>
            )}

            {effectiveChoice === "new" && (
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="ship-name" className="block text-xs font-medium text-muted">
                    Full Name
                  </label>
                  <input
                    id="ship-name"
                    type="text"
                    required
                    value={fullName || user.full_name}
                    onChange={(e) => setFullName(e.target.value)}
                    className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="ship-phone" className="block text-xs font-medium text-muted">
                    Phone
                  </label>
                  <input
                    id="ship-phone"
                    type="tel"
                    required
                    value={phone || user.phone || ""}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="555-0100"
                    className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="ship-line1" className="block text-xs font-medium text-muted">
                    Street Address
                  </label>
                  <input
                    id="ship-line1"
                    type="text"
                    required
                    value={line1}
                    onChange={(e) => setLine1(e.target.value)}
                    placeholder="240 Mercer Street"
                    className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="ship-line2" className="block text-xs font-medium text-muted">
                    Apartment / Suite (optional)
                  </label>
                  <input
                    id="ship-line2"
                    type="text"
                    value={line2}
                    onChange={(e) => setLine2(e.target.value)}
                    className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="ship-city" className="block text-xs font-medium text-muted">
                    City
                  </label>
                  <input
                    id="ship-city"
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="ship-state" className="block text-xs font-medium text-muted">
                    State / Region
                  </label>
                  <input
                    id="ship-state"
                    type="text"
                    required
                    value={stateRegion}
                    onChange={(e) => setStateRegion(e.target.value)}
                    className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="ship-postal" className="block text-xs font-medium text-muted">
                    Postal Code
                  </label>
                  <input
                    id="ship-postal"
                    type="text"
                    required
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="ship-country" className="block text-xs font-medium text-muted">
                    Country (2-letter ISO)
                  </label>
                  <input
                    id="ship-country"
                    type="text"
                    required
                    maxLength={2}
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink uppercase"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-muted sm:col-span-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveNewAddress}
                    onChange={(e) => setSaveNewAddress(e.target.checked)}
                    className="accent-forest"
                  />
                  Save this address to my account
                </label>
              </div>
            )}
          </section>

          {/* Payment Method */}
          <section className="rounded-sm border border-border bg-surface p-6">
            <h2 className="font-serif text-2xl text-ink">2. Payment Method</h2>
            <p className="mt-1 text-xs text-muted">
              All totals and payment verification are enforced server-side. No real charges occur.
            </p>

            <div className="mt-4 space-y-3">
              {sandboxEnabled && (
                <label
                  className={`flex items-start gap-3 rounded-sm border p-4 cursor-pointer transition-colors ${
                    effectiveProvider === "sandbox_simulator"
                      ? "border-forest bg-forest/[0.04]"
                      : "border-border hover:border-ink"
                  }`}
                >
                  <input
                    type="radio"
                    name="payment_provider"
                    checked={effectiveProvider === "sandbox_simulator"}
                    onChange={() => setPaymentProvider("sandbox_simulator")}
                    className="mt-1 accent-forest"
                  />
                  <div className="text-sm">
                    <p className="font-medium text-ink">Sandbox Payment Simulator (Test Mode)</p>
                    <p className="mt-0.5 text-xs text-muted">
                      Create your order and test Approved, 3DS Action, or Declined outcomes through
                      the server-side transaction verifier.
                    </p>
                  </div>
                </label>
              )}

              <label
                className={`flex items-start gap-3 rounded-sm border p-4 transition-colors ${
                  stripeConfigured
                    ? "cursor-pointer hover:border-ink"
                    : "cursor-not-allowed opacity-65"
                } ${
                  effectiveProvider === "stripe_sandbox"
                    ? "border-forest bg-forest/[0.04]"
                    : "border-border"
                }`}
              >
                <input
                  type="radio"
                  name="payment_provider"
                  disabled={!stripeConfigured}
                  checked={effectiveProvider === "stripe_sandbox"}
                  onChange={() => setPaymentProvider("stripe_sandbox")}
                  className="mt-1 accent-forest"
                />
                <div className="text-sm">
                  <p className="font-medium text-ink">Stripe Test Mode (Webhook Verified)</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {stripeConfigured
                      ? "Creates a Stripe test-mode PaymentIntent and confirms via verified webhook."
                      : "Stripe test credentials are not configured for this environment yet."}
                  </p>
                </div>
              </label>

              {noPaymentProviderReady && (
                <p
                  role="alert"
                  className="rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/5 px-3 py-2 text-xs text-[#A63A3A]"
                >
                  Online payments are currently unavailable because no payment gateway is
                  configured on the server.
                </p>
              )}
            </div>
          </section>
        </div>

        {/* Right: Server-Authoritative Order Summary */}
        <aside className="lg:col-span-5">
          <div className="sticky top-24 rounded-sm border border-border bg-surface p-6">
            <h2 className="font-serif text-2xl text-ink">Order Summary</h2>

            {previewQuery.isLoading ? (
              <div className="mt-5 space-y-3">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : previewQuery.isError ? (
              <div className="mt-5">
                <ErrorFallback
                  error={previewQuery.error}
                  title="Checkout validation failed"
                  onRetry={() => void previewQuery.refetch()}
                />
              </div>
            ) : preview ? (
              <>
                <ul className="mt-5 divide-y divide-border">
                  {preview.items.map((item) => (
                    <li
                      key={item.variant_id}
                      className="flex items-start justify-between gap-4 py-3 text-sm"
                    >
                      <div>
                        <p className="font-medium text-ink">{item.product_name}</p>
                        <p className="text-xs text-muted">
                          {item.variant_label} &times; {item.quantity}
                        </p>
                      </div>
                      <span className="font-medium tabular-nums text-ink">
                        {formatPrice(item.line_total)}
                      </span>
                    </li>
                  ))}
                </ul>

                <dl className="mt-5 space-y-2.5 border-t border-border pt-5 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-muted">Subtotal</dt>
                    <dd className="tabular-nums text-ink">{formatPrice(preview.subtotal)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted">Shipping</dt>
                    <dd className="tabular-nums text-ink">
                      {Number.parseFloat(preview.shipping_cost) === 0
                        ? "Complimentary"
                        : formatPrice(preview.shipping_cost)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted">Estimated Tax (8%)</dt>
                    <dd className="tabular-nums text-ink">{formatPrice(preview.tax_amount)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-border pt-3 text-base font-semibold">
                    <dt className="text-ink">Total</dt>
                    <dd className="tabular-nums text-ink">{formatPrice(preview.total_amount)}</dd>
                  </div>
                </dl>

                {submitError && (
                  <p
                    role="alert"
                    className="mt-4 rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/5 px-3 py-2 text-xs text-[#A63A3A]"
                  >
                    {submitError}
                  </p>
                )}

                <Button
                  type="submit"
                  size="lg"
                  disabled={orderMutation.isPending || noPaymentProviderReady}
                  className="mt-6 w-full"
                >
                  {orderMutation.isPending ? "Creating Order..." : "Place Order"}
                </Button>

                <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-muted">
                  <ShieldCheck className="h-3.5 w-3.5 text-forest" />
                  Stock locked atomically &amp; totals computed by PostgreSQL
                </p>
              </>
            ) : null}
          </div>
        </aside>
      </form>
    </div>
  );
}
