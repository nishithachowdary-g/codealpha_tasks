import { AlertTriangle, ArrowRight, Info, Minus, Plus, ShoppingBag, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { buttonClasses } from "@/components/ui/buttonStyles";
import { useBag } from "@/features/bag/context/useBag";
import { formatPrice } from "@/lib/formatters";

export function BagDrawer() {
  const {
    items,
    isOpen,
    isSyncing,
    isAuthenticatedBag,
    subtotal,
    hasStockIssues,
    notices,
    errorMessage,
    clearError,
    dismissNotices,
    closeBag,
    updateQuantity,
    removeItem,
    clearBag,
  } = useBag();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeBag();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, closeBag]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Shopping bag"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeBag}
            className="fixed inset-0 bg-ink/35"
          />

          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
            className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-border bg-canvas shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div>
                <h2 className="font-serif text-2xl text-ink">Your Bag</h2>
                <p className="text-xs text-muted">
                  {isAuthenticatedBag
                    ? isSyncing
                      ? "Syncing with your account..."
                      : "Synced to your account"
                    : "Guest bag — sign in at checkout to sync"}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close shopping bag"
                onClick={closeBag}
                className="inline-flex h-9 w-9 items-center justify-center rounded-sm text-muted hover:bg-stone hover:text-ink cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              {errorMessage && (
                <div
                  role="alert"
                  className="mb-4 flex items-start justify-between gap-3 rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/5 p-3 text-xs text-[#A63A3A]"
                >
                  <span>{errorMessage}</span>
                  <button
                    type="button"
                    aria-label="Dismiss bag error"
                    onClick={clearError}
                    className="shrink-0 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {notices.length > 0 && (
                <div className="mb-4 rounded-sm border border-bronze/30 bg-bronze-soft p-3 text-xs text-ink">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-bronze" />
                      <ul className="space-y-1">
                        {notices.map((msg, idx) => (
                          <li key={idx}>{msg}</li>
                        ))}
                      </ul>
                    </div>
                    <button
                      type="button"
                      aria-label="Dismiss merge notices"
                      onClick={dismissNotices}
                      className="shrink-0 text-muted hover:text-ink cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {items.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-stone text-muted">
                    <ShoppingBag className="h-5 w-5" />
                  </div>
                  <p className="font-serif text-xl text-ink">Your bag is empty</p>
                  <p className="mt-1.5 max-w-xs text-sm text-muted">
                    Explore the collection to select editions and save objects to your bag.
                  </p>
                  <Link
                    to="/products"
                    onClick={closeBag}
                    className={`mt-6 ${buttonClasses({ variant: "outline", size: "sm" })}`}
                  >
                    Browse Collection
                  </Link>
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {items.map((item) => (
                    <li key={item.id || item.variantId} className="flex gap-4 py-4">
                      <Link
                        to={`/products/${item.productSlug}`}
                        onClick={closeBag}
                        className="h-24 w-20 shrink-0 overflow-hidden rounded-sm border border-border bg-stone"
                      >
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.productName}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-xs text-muted">
                            No image
                          </div>
                        )}
                      </Link>

                      <div className="flex flex-1 flex-col justify-between">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[11px] font-medium tracking-[0.12em] uppercase text-muted">
                              {item.brand}
                            </p>
                            <Link
                              to={`/products/${item.productSlug}`}
                              onClick={closeBag}
                              className="text-sm font-medium text-ink hover:underline"
                            >
                              {item.productName}
                            </Link>
                            <p className="text-xs text-muted">{item.variantLabel}</p>
                            {!item.isAvailable && (
                              <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#A63A3A]">
                                <AlertTriangle className="h-3 w-3" />
                                Only {item.maxStock} left in stock
                              </p>
                            )}
                          </div>
                          <p className="text-sm font-medium tabular-nums text-ink">
                            {formatPrice(item.unitPrice * item.quantity)}
                          </p>
                        </div>

                        <div className="mt-3 flex items-center justify-between">
                          <div className="inline-flex items-center rounded-sm border border-border bg-surface">
                            <button
                              type="button"
                              aria-label={`Decrease quantity of ${item.productName}`}
                              disabled={isSyncing}
                              onClick={() => void updateQuantity(item.id, item.quantity - 1)}
                              className="p-1.5 text-muted hover:text-ink disabled:opacity-40 cursor-pointer"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-8 text-center text-xs font-medium tabular-nums text-ink">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase quantity of ${item.productName}`}
                              disabled={isSyncing || item.quantity >= item.maxStock}
                              onClick={() => void updateQuantity(item.id, item.quantity + 1)}
                              className="p-1.5 text-muted hover:text-ink disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            aria-label={`Remove ${item.productName}`}
                            disabled={isSyncing}
                            onClick={() => void removeItem(item.id)}
                            className="inline-flex items-center gap-1 text-xs text-muted hover:text-[#A63A3A] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Remove
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {items.length > 0 && (
              <div className="border-t border-border bg-surface px-6 py-5">
                {hasStockIssues && (
                  <p className="mb-3 rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/5 px-3 py-2 text-xs text-[#A63A3A]">
                    Adjust item quantities to match current availability before checkout.
                  </p>
                )}

                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted">Subtotal</span>
                  <span className="font-semibold tabular-nums text-ink">{formatPrice(subtotal)}</span>
                </div>
                <p className="mt-1 text-[11px] text-muted">
                  Complimentary shipping on orders over $250.00. Tax calculated at checkout.
                </p>

                <div className="mt-4 flex items-center justify-between gap-3">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isSyncing}
                    onClick={() => void clearBag()}
                  >
                    Clear
                  </Button>
                  {hasStockIssues ? (
                    <Button size="sm" disabled className="flex-1">
                      Resolve Stock Issues
                    </Button>
                  ) : (
                    <Link
                      to="/checkout"
                      onClick={closeBag}
                      className={buttonClasses({
                        variant: "primary",
                        size: "sm",
                        className: "flex-1",
                      })}
                    >
                      Proceed to Checkout
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
              </div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
