import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, Heart, Minus, Plus, ShoppingBag, Star } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { buttonClasses } from "@/components/ui/buttonStyles";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorFallback } from "@/components/ui/ErrorFallback";
import { ProductDetailSkeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/features/auth/context/useAuth";
import { useBag } from "@/features/bag/context/useBag";
import { useWishlist } from "@/features/wishlist/context/useWishlist";
import {
  createProductReview,
  fetchProductDetail,
  fetchProductRecommendations,
  fetchProductReviews,
} from "@/features/catalog/api/catalogApi";
import { ProductCard } from "@/features/catalog/components/ProductCard";
import { ApiError } from "@/lib/apiClient";
import { formatPrice, formatShortDate, resolveMediaUrl } from "@/lib/formatters";
import type { ProductVariant } from "@/types/api";

export function ProductDetailPage() {
  const { slug = "" } = useParams();
  return <ProductDetailContent key={slug} slug={slug} />;
}

function ProductDetailContent({ slug }: { slug: string }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { addItem } = useBag();
  const { isWishlisted, toggleWishlist } = useWishlist();
  const navigate = useNavigate();
  const location = useLocation();

  const [selectedVariantId, setSelectedVariantId] = useState<string>("");
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [failedImageUrls, setFailedImageUrls] = useState<Record<string, true>>({});
  const [quantity, setQuantity] = useState(1);

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState("");
  const [reviewComment, setReviewComment] = useState("");
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSuccess, setReviewSuccess] = useState(false);

  const productQuery = useQuery({
    queryKey: ["product", slug],
    queryFn: () => fetchProductDetail(slug),
    enabled: Boolean(slug),
  });

  const recommendationsQuery = useQuery({
    queryKey: ["product", slug, "recommendations"],
    queryFn: () => fetchProductRecommendations(slug),
    enabled: Boolean(slug),
  });

  const reviewsQuery = useQuery({
    queryKey: ["product", slug, "reviews"],
    queryFn: () => fetchProductReviews(slug),
    enabled: Boolean(slug),
  });

  const product = productQuery.data;

  const reviewMutation = useMutation({
    mutationFn: (payload: { rating: number; title: string; comment: string }) =>
      createProductReview(slug, payload),
    onSuccess: async () => {
      setReviewTitle("");
      setReviewComment("");
      setReviewRating(5);
      setReviewError(null);
      setReviewSuccess(true);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["product", slug] }),
        queryClient.invalidateQueries({ queryKey: ["product", slug, "reviews"] }),
      ]);
    },
    onError: (err) => {
      setReviewSuccess(false);
      setReviewError(err instanceof ApiError ? err.message : "Could not submit review.");
    },
  });

  if (productQuery.isLoading) {
    return <ProductDetailSkeleton />;
  }

  if (productQuery.isError) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <ErrorFallback
          error={productQuery.error}
          title="Product could not be loaded"
          onRetry={() => void productQuery.refetch()}
        />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <EmptyState
          title="Object not found"
          description="This item may have been archived or moved."
          action={
            <Link to="/products" className={buttonClasses({ variant: "outline" })}>
              Return to Collection
            </Link>
          }
        />
      </div>
    );
  }

  const preferredVariant =
    product.variants.find((v) => v.is_default && v.in_stock) ??
    product.variants.find((v) => v.in_stock) ??
    product.variants[0];

  const activeVariant: ProductVariant | undefined =
    product.variants.find((v) => v.id === selectedVariantId) ?? preferredVariant;

  const activePrice = activeVariant?.price ?? product.base_price;
  const activeStock = activeVariant?.stock_qty ?? 0;
  const isVariantInStock = Boolean(activeVariant?.in_stock && activeStock > 0);

  const images = product.images.length
    ? product.images
    : product.primary_image
      ? [product.primary_image]
      : [];
  const currentImage = images[selectedImageIndex] ?? images[0] ?? null;
  const currentImageUrl = resolveMediaUrl(currentImage?.image);

  const handleAddToBag = async () => {
    if (!activeVariant || !isVariantInStock) return;
    await addItem(
      {
        variantId: activeVariant.id,
        productSlug: product.slug,
        productName: product.name,
        brand: product.brand || product.category.name,
        variantLabel: activeVariant.label,
        sku: activeVariant.sku,
        unitPrice: Number.parseFloat(activeVariant.price),
        maxStock: activeVariant.stock_qty,
        imageUrl: resolveMediaUrl(product.primary_image?.image ?? images[0]?.image),
      },
      quantity,
    );
  };

  const savedInWishlist = isWishlisted(product.id);

  const handleToggleWishlist = async () => {
    const ok = await toggleWishlist(product.id);
    if (!ok) {
      navigate(`/login?next=${encodeURIComponent(location.pathname)}`);
    }
  };

  const handleReviewSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!reviewComment.trim()) {
      setReviewError("Please write a short comment before submitting.");
      return;
    }
    reviewMutation.mutate({
      rating: reviewRating,
      title: reviewTitle.trim(),
      comment: reviewComment.trim(),
    });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="mb-8 flex items-center gap-2 text-xs text-muted">
        <Link to="/" className="hover:text-ink">
          Home
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <Link to="/products" className="hover:text-ink">
          Collection
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <Link
          to={`/products?category=${encodeURIComponent(product.category.slug)}`}
          className="hover:text-ink"
        >
          {product.category.name}
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="truncate font-medium text-ink">{product.name}</span>
      </nav>

      {/* Main Product Grid */}
      <div className="grid gap-12 lg:grid-cols-12">
        {/* Image Gallery */}
        <div className="lg:col-span-7">
          <div className="aspect-[3/4] overflow-hidden rounded-sm border border-border bg-stone">
            {currentImageUrl && !failedImageUrls[currentImageUrl] ? (
              <img
                src={currentImageUrl}
                alt={currentImage?.alt_text || product.name}
                onError={() =>
                  setFailedImageUrls((prev) => ({ ...prev, [currentImageUrl]: true }))
                }
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-sm text-muted">
                No studio photograph uploaded yet
              </div>
            )}
          </div>

          {images.length > 1 && (
            <div className="mt-4 grid grid-cols-5 gap-3">
              {images.map((img, idx) => {
                const thumbUrl = resolveMediaUrl(img.image);
                return (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setSelectedImageIndex(idx)}
                    className={`aspect-square overflow-hidden rounded-sm border transition-colors cursor-pointer ${
                      idx === selectedImageIndex
                        ? "border-forest ring-1 ring-forest"
                        : "border-border hover:border-ink"
                    }`}
                  >
                    {thumbUrl && !failedImageUrls[thumbUrl] ? (
                      <img
                        src={thumbUrl}
                        alt={img.alt_text || `${product.name} view ${idx + 1}`}
                        onError={() =>
                          setFailedImageUrls((prev) => ({ ...prev, [thumbUrl]: true }))
                        }
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-stone text-[10px] text-muted">
                        View {idx + 1}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Product Info */}
        <div className="lg:col-span-5">
          <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">
            {product.brand || product.category.name}
          </p>
          <h1 className="mt-2 font-serif text-4xl leading-tight tracking-tight text-ink sm:text-5xl">
            {product.name}
          </h1>
          {product.subtitle && (
            <p className="mt-2 text-base text-muted">{product.subtitle}</p>
          )}

          {/* Price & Rating Row */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
            <div className="flex items-baseline gap-3 tabular-nums">
              <span className="text-2xl font-semibold text-ink">{formatPrice(activePrice)}</span>
              {product.compare_at_price &&
                Number.parseFloat(product.compare_at_price) > Number.parseFloat(activePrice) && (
                  <span className="text-sm text-muted line-through">
                    {formatPrice(product.compare_at_price)}
                  </span>
                )}
            </div>

            {product.review_count > 0 && product.average_rating !== null && (
              <a
                href="#reviews"
                className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink tabular-nums"
              >
                <Star className="h-4 w-4 fill-bronze text-bronze" />
                <span className="font-medium text-ink">
                  {product.average_rating.toFixed(1)}
                </span>
                <span>({product.review_count} reviews)</span>
              </a>
            )}
          </div>

          {/* Variants */}
          {product.variants.length > 0 && (
            <div className="mt-6">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold tracking-[0.14em] uppercase text-ink">
                  Finish / Edition
                </span>
                {activeVariant && (
                  <span className="tabular-nums text-muted">SKU: {activeVariant.sku}</span>
                )}
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {product.variants.map((variant) => {
                  const selected = variant.id === activeVariant?.id;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => {
                        setSelectedVariantId(variant.id);
                        setQuantity(1);
                      }}
                      className={`flex items-center justify-between rounded-sm border px-3.5 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                        selected
                          ? "border-forest bg-forest/[0.04] font-medium text-ink"
                          : "border-border bg-surface text-ink hover:border-ink"
                      }`}
                    >
                      <span className="truncate">{variant.label}</span>
                      <span className="ml-2 shrink-0 text-xs tabular-nums text-muted">
                        {variant.in_stock ? formatPrice(variant.price) : "Sold out"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Stock Status */}
          <div className="mt-6 flex items-center gap-2 text-xs">
            <span
              className={`h-2 w-2 rounded-full ${
                isVariantInStock ? "bg-[#1E6B47]" : "bg-[#A63A3A]"
              }`}
            />
            <span className="font-medium text-ink tabular-nums">
              {isVariantInStock
                ? `In stock — ${activeStock} ready to ship`
                : "Currently out of stock for this edition"}
            </span>
          </div>

          {/* Quantity + Add to Bag */}
          <div className="mt-6 flex items-center gap-3">
            <div className="inline-flex h-12 items-center rounded-sm border border-border bg-surface">
              <button
                type="button"
                aria-label="Decrease quantity"
                disabled={!isVariantInStock || quantity <= 1}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="px-3 text-muted hover:text-ink disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="min-w-10 text-center text-sm font-medium tabular-nums text-ink">
                {quantity}
              </span>
              <button
                type="button"
                aria-label="Increase quantity"
                disabled={!isVariantInStock || quantity >= activeStock}
                onClick={() => setQuantity((q) => Math.min(activeStock, q + 1))}
                className="px-3 text-muted hover:text-ink disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            <Button
              size="lg"
              disabled={!isVariantInStock}
              onClick={() => void handleAddToBag()}
              className="h-12 flex-1"
            >
              <ShoppingBag className="h-4 w-4" />
              {isVariantInStock ? "Add to Bag" : "Out of Stock"}
            </Button>

            <button
              type="button"
              aria-label={savedInWishlist ? "Remove from wishlist" : "Save to wishlist"}
              aria-pressed={savedInWishlist}
              onClick={() => void handleToggleWishlist()}
              className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-sm border border-border bg-surface text-ink hover:border-ink cursor-pointer"
            >
              <Heart
                className={`h-4 w-4 ${savedInWishlist ? "fill-bronze text-bronze" : "text-ink"}`}
              />
            </button>
          </div>

          <p className="mt-2.5 text-[11px] text-muted">
            {user
              ? "Synced directly with your ShopSphere account bag."
              : "Saved in your browser bag — sign in at checkout to sync & place your order."}
          </p>

          {/* Description */}
          <div className="mt-8 border-t border-border pt-6">
            <h2 className="text-xs font-semibold tracking-[0.16em] uppercase text-ink">
              Specifications &amp; Materiality
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">{product.description}</p>
          </div>
        </div>
      </div>

      {/* Reviews Section */}
      <section id="reviews" className="mt-20 border-t border-border pt-14">
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">
              Customer Perspectives
            </p>
            <h2 className="mt-2 font-serif text-3xl text-ink">Reviews</h2>

            {user ? (
              <form
                onSubmit={handleReviewSubmit}
                className="mt-6 space-y-4 rounded-sm border border-border bg-surface p-6"
              >
                <h3 className="text-sm font-semibold text-ink">Write a Review</h3>

                <div>
                  <label htmlFor="review-rating" className="block text-xs font-medium text-muted">
                    Rating
                  </label>
                  <select
                    id="review-rating"
                    value={reviewRating}
                    onChange={(e) => setReviewRating(Number(e.target.value))}
                    className="mt-1.5 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} {n === 1 ? "Star" : "Stars"}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="review-title" className="block text-xs font-medium text-muted">
                    Headline (optional)
                  </label>
                  <input
                    id="review-title"
                    type="text"
                    maxLength={120}
                    value={reviewTitle}
                    onChange={(e) => setReviewTitle(e.target.value)}
                    placeholder="Precision build and balanced light"
                    className="mt-1.5 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                  />
                </div>

                <div>
                  <label htmlFor="review-comment" className="block text-xs font-medium text-muted">
                    Your Experience
                  </label>
                  <textarea
                    id="review-comment"
                    rows={3}
                    required
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Share build quality, finish, or daily use notes..."
                    className="mt-1.5 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                  />
                </div>

                {reviewError && (
                  <p role="alert" className="text-xs text-[#A63A3A]">
                    {reviewError}
                  </p>
                )}
                {reviewSuccess && (
                  <p className="inline-flex items-center gap-1.5 text-xs text-[#1E6B47]">
                    <Check className="h-3.5 w-3.5" />
                    Review published.
                  </p>
                )}

                <Button type="submit" size="sm" disabled={reviewMutation.isPending}>
                  {reviewMutation.isPending ? "Publishing..." : "Publish Review"}
                </Button>
              </form>
            ) : (
              <div className="mt-6 rounded-sm border border-border bg-surface p-6">
                <p className="text-sm text-muted">
                  Sign in to share a verified review for {product.name}.
                </p>
                <Link
                  to="/login"
                  className={`mt-4 ${buttonClasses({ variant: "outline", size: "sm" })}`}
                >
                  Sign in to Review
                </Link>
              </div>
            )}
          </div>

          <div className="lg:col-span-7">
            {reviewsQuery.isLoading ? (
              <p className="text-sm text-muted">Loading reviews...</p>
            ) : reviewsQuery.isError ? (
              <ErrorFallback
                error={reviewsQuery.error}
                title="Unable to load reviews"
                onRetry={() => void reviewsQuery.refetch()}
              />
            ) : reviewsQuery.data && reviewsQuery.data.results.length === 0 ? (
              <EmptyState
                title="No reviews yet"
                description="Be the first customer to share notes on materials, ergonomics, and finish."
              />
            ) : (
              <ul className="divide-y divide-border rounded-sm border border-border bg-surface px-6">
                {reviewsQuery.data?.results.map((rev) => (
                  <li key={rev.id} className="py-6">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-1 text-bronze">
                        {Array.from({ length: 5 }).map((_, idx) => (
                          <Star
                            key={idx}
                            className={`h-3.5 w-3.5 ${
                              idx < rev.rating ? "fill-bronze text-bronze" : "text-border"
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-xs text-muted">{formatShortDate(rev.created_at)}</span>
                    </div>
                    {rev.title && (
                      <h3 className="mt-2 text-sm font-semibold text-ink">{rev.title}</h3>
                    )}
                    <p className="mt-1.5 text-sm leading-relaxed text-muted">{rev.comment}</p>
                    <p className="mt-3 text-xs font-medium text-ink">
                      {rev.author_name}
                      {rev.is_verified_purchase && (
                        <span className="ml-2 text-forest">· Verified Purchase</span>
                      )}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Related Products */}
      {recommendationsQuery.data && recommendationsQuery.data.length > 0 && (
        <section className="mt-20 border-t border-border pt-14">
          <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">
            Complementary Objects
          </p>
          <h2 className="mt-2 font-serif text-3xl text-ink">Related in {product.category.name}</h2>

          <div className="mt-8 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {recommendationsQuery.data.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
