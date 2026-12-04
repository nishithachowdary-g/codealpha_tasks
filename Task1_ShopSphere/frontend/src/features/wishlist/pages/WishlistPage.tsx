import { Heart, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { buttonClasses } from "@/components/ui/buttonStyles";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorFallback } from "@/components/ui/ErrorFallback";
import { ProductCardSkeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/features/auth/context/useAuth";
import { ProductCard } from "@/features/catalog/components/ProductCard";
import { useWishlist } from "@/features/wishlist/context/useWishlist";

export function WishlistPage() {
  const { user, isInitializing } = useAuth();
  const { items, isLoading, isError, error, removeItem, refetch } = useWishlist();

  if (isInitializing) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-14 text-sm text-muted sm:px-6 lg:px-8">
        Loading saved wishlist...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-stone text-bronze">
          <Heart className="h-5 w-5" />
        </div>
        <h1 className="font-serif text-4xl text-ink">Saved Wishlist</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Sign in to sync and revisit your curated objects across devices.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link to="/login?next=%2Fwishlist" className={buttonClasses()}>
            Sign In
          </Link>
          <Link to="/register?next=%2Fwishlist" className={buttonClasses({ variant: "outline" })}>
            Create Account
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <div className="border-b border-border pb-6">
        <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">
          Personal Curation
        </p>
        <h1 className="mt-2 font-serif text-4xl text-ink sm:text-5xl">Saved Wishlist</h1>
        <p className="mt-2 text-sm text-muted">
          {items.length} {items.length === 1 ? "object" : "objects"} saved
        </p>
      </div>

      <div className="mt-10">
        {isLoading ? (
          <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <ProductCardSkeleton key={idx} />
            ))}
          </div>
        ) : isError ? (
          <ErrorFallback
            error={error}
            title="Could not load wishlist"
            onRetry={() => void refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Heart className="h-5 w-5" />}
            title="Your wishlist is empty"
            description="Select the heart icon on any object in the collection to keep track of editions you are considering."
            action={
              <Link to="/products" className={buttonClasses({ variant: "outline", size: "sm" })}>
                Explore Collection
              </Link>
            }
          />
        ) : (
          <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((product) => (
              <div key={product.id} className="flex flex-col">
                <ProductCard product={product} />
                <div className="mt-3 flex items-center gap-2 border-t border-border pt-3">
                  <Link
                    to={`/products/${product.slug}`}
                    className={buttonClasses({
                      variant: "outline",
                      size: "sm",
                      className: "flex-1",
                    })}
                  >
                    Select Edition
                  </Link>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${product.name}`}
                    onClick={() => void removeItem(product.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
