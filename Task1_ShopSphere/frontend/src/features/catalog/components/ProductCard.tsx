import { Heart, Star } from "lucide-react";
import { useState, type MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useWishlist } from "@/features/wishlist/context/useWishlist";
import { formatPrice, resolveMediaUrl } from "@/lib/formatters";
import type { ProductListItem } from "@/types/api";

export function ProductCard({ product }: { product: ProductListItem }) {
  const { isWishlisted, toggleWishlist } = useWishlist();
  const navigate = useNavigate();
  const location = useLocation();

  const saved = isWishlisted(product.id);
  const imageUrl = resolveMediaUrl(product.primary_image?.image);
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const showImage = Boolean(imageUrl && failedImageUrl !== imageUrl);
  const hasDiscount =
    product.compare_at_price !== null &&
    Number.parseFloat(product.compare_at_price) > Number.parseFloat(product.base_price);

  const handleWishlistClick = async (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const ok = await toggleWishlist(product.id);
    if (!ok) {
      const next = encodeURIComponent(`${location.pathname}${location.search}`);
      navigate(`/login?next=${next}`);
    }
  };

  return (
    <article className="group flex flex-col">
      <div className="relative aspect-[3/4] overflow-hidden rounded-sm border border-border bg-stone">
        <Link to={`/products/${product.slug}`} className="block h-full w-full">
          {showImage && imageUrl ? (
            <img
              src={imageUrl}
              alt={product.primary_image?.alt_text || product.name}
              loading="lazy"
              onError={() => setFailedImageUrl(imageUrl)}
              className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center px-4 text-center text-xs text-muted">
              {product.name}
            </div>
          )}
        </Link>

        <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-1.5">
          {!product.in_stock ? (
            <span className="rounded-sm border border-border bg-canvas/95 px-2.5 py-1 text-[10px] font-medium tracking-[0.14em] uppercase text-muted">
              Sold Out
            </span>
          ) : product.is_featured ? (
            <span className="rounded-sm bg-forest px-2.5 py-1 text-[10px] font-medium tracking-[0.14em] uppercase text-canvas">
              Featured
            </span>
          ) : null}
        </div>

        <button
          type="button"
          aria-label={saved ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
          aria-pressed={saved}
          onClick={(e) => void handleWishlistClick(e)}
          className="absolute top-3 right-3 inline-flex h-8 w-8 items-center justify-center rounded-full border border-border/80 bg-canvas/90 text-ink transition-colors hover:bg-surface cursor-pointer"
        >
          <Heart
            className={`h-4 w-4 ${saved ? "fill-bronze text-bronze" : "text-ink"}`}
            strokeWidth={1.75}
          />
        </button>
      </div>

      <div className="mt-4 flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium tracking-[0.14em] uppercase text-muted">
            {product.brand || product.category.name}
          </p>
          <h3 className="mt-1 truncate text-base font-medium text-ink">
            <Link to={`/products/${product.slug}`} className="hover:text-forest">
              {product.name}
            </Link>
          </h3>
        </div>

        <div className="shrink-0 text-right tabular-nums">
          <p className="text-sm font-semibold text-ink">{formatPrice(product.base_price)}</p>
          {hasDiscount && product.compare_at_price && (
            <p className="text-xs text-muted line-through">
              {formatPrice(product.compare_at_price)}
            </p>
          )}
        </div>
      </div>

      {product.subtitle && (
        <p className="mt-1 line-clamp-1 text-xs text-muted">{product.subtitle}</p>
      )}

      {product.review_count > 0 && product.average_rating !== null && (
        <div className="mt-2 flex items-center gap-1.5 text-xs text-muted tabular-nums">
          <Star className="h-3.5 w-3.5 fill-bronze text-bronze" />
          <span className="font-medium text-ink">{product.average_rating.toFixed(1)}</span>
          <span>({product.review_count})</span>
        </div>
      )}
    </article>
  );
}
