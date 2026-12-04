import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorFallback } from "@/components/ui/ErrorFallback";
import { ProductCardSkeleton } from "@/components/ui/Skeleton";
import { fetchCategories, fetchProducts } from "@/features/catalog/api/catalogApi";
import { ProductCard } from "@/features/catalog/components/ProductCard";

const BRAND_OPTIONS = [
  "Atelier Lumina",
  "Klang Acoustics",
  "Forma Studio",
  "Vektor Carry",
];

const SORT_OPTIONS = [
  { label: "Newest Arrivals", value: "-created_at" },
  { label: "Price: Low to High", value: "base_price" },
  { label: "Price: High to Low", value: "-base_price" },
  { label: "Top Rated", value: "-average_rating" },
  { label: "Alphabetical (A–Z)", value: "name" },
];

export function CatalogPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const category = searchParams.get("category") ?? "";
  const search = searchParams.get("search") ?? "";
  const minPrice = searchParams.get("min_price") ?? "";
  const maxPrice = searchParams.get("max_price") ?? "";
  const brand = searchParams.get("brand") ?? "";
  const inStock = searchParams.get("in_stock") === "true";
  const isFeatured = searchParams.get("is_featured") === "true";
  const ordering = searchParams.get("ordering") ?? "-created_at";
  const page = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);

  const [draftSearch, setDraftSearch] = useState<string | null>(null);
  const [draftMinPrice, setDraftMinPrice] = useState<string | null>(null);
  const [draftMaxPrice, setDraftMaxPrice] = useState<string | null>(null);

  const searchInput = draftSearch ?? search;
  const minPriceInput = draftMinPrice ?? minPrice;
  const maxPriceInput = draftMaxPrice ?? maxPrice;

  const updateParam = (updates: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined || value === "") {
        next.delete(key);
      } else {
        next.set(key, value);
      }
    }
    if (!("page" in updates)) {
      next.delete("page");
    }
    setSearchParams(next);
  };

  const resetAllFilters = () => {
    setDraftSearch(null);
    setDraftMinPrice(null);
    setDraftMaxPrice(null);
    setSearchParams({});
  };

  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: fetchCategories,
  });

  const productsQuery = useQuery({
    queryKey: [
      "products",
      { category, search, minPrice, maxPrice, brand, inStock, isFeatured, ordering, page },
    ],
    queryFn: () =>
      fetchProducts({
        category: category || undefined,
        search: search || undefined,
        min_price: minPrice || undefined,
        max_price: maxPrice || undefined,
        brand: brand || undefined,
        in_stock: inStock || undefined,
        is_featured: isFeatured || undefined,
        ordering,
        page,
        page_size: 12,
      }),
    placeholderData: keepPreviousData,
  });

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = searchInput.trim();
    setDraftSearch(null);
    updateParam({ search: trimmed || undefined });
  };

  const handlePriceApply = (event: FormEvent) => {
    event.preventDefault();
    const nextMin = minPriceInput.trim();
    const nextMax = maxPriceInput.trim();
    setDraftMinPrice(null);
    setDraftMaxPrice(null);
    updateParam({
      min_price: nextMin || undefined,
      max_price: nextMax || undefined,
    });
  };

  const totalCount = productsQuery.data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / 12));
  const hasActiveFilters = Boolean(
    category || search || minPrice || maxPrice || brand || inStock || isFeatured,
  );

  const filterPanel = (
    <div className="space-y-8">
      {/* Categories */}
      <div>
        <h2 className="text-xs font-semibold tracking-[0.16em] uppercase text-ink">
          Category
        </h2>
        <ul className="mt-3 space-y-1.5 text-sm">
          <li>
            <button
              type="button"
              onClick={() => updateParam({ category: undefined })}
              className={`w-full rounded-sm px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                !category
                  ? "bg-forest font-medium text-canvas"
                  : "text-muted hover:bg-stone hover:text-ink"
              }`}
            >
              All Objects
            </button>
          </li>
          {categoriesQuery.data?.map((cat) => (
            <li key={cat.id}>
              <button
                type="button"
                onClick={() => updateParam({ category: cat.slug })}
                className={`w-full rounded-sm px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                  category === cat.slug
                    ? "bg-forest font-medium text-canvas"
                    : "text-muted hover:bg-stone hover:text-ink"
                }`}
              >
                {cat.name}
              </button>
              {cat.children.length > 0 && (
                <ul className="mt-1 ml-3 space-y-1 border-l border-border pl-2.5">
                  {cat.children.map((child) => (
                    <li key={child.id}>
                      <button
                        type="button"
                        onClick={() => updateParam({ category: child.slug })}
                        className={`w-full rounded-sm px-2 py-1 text-left text-xs transition-colors cursor-pointer ${
                          category === child.slug
                            ? "bg-forest/10 font-semibold text-forest"
                            : "text-muted hover:text-ink"
                        }`}
                      >
                        {child.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </div>

      {/* Price Range */}
      <form onSubmit={handlePriceApply} className="border-t border-border pt-6">
        <h2 className="text-xs font-semibold tracking-[0.16em] uppercase text-ink">
          Price Range (USD)
        </h2>
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="min-price" className="sr-only">
              Minimum price
            </label>
            <input
              id="min-price"
              type="number"
              min="0"
              step="1"
              placeholder="Min"
              value={minPriceInput}
              onChange={(e) => setDraftMinPrice(e.target.value)}
              className="w-full rounded-sm border border-border bg-surface px-3 py-2 text-xs text-ink tabular-nums placeholder:text-muted"
            />
          </div>
          <div>
            <label htmlFor="max-price" className="sr-only">
              Maximum price
            </label>
            <input
              id="max-price"
              type="number"
              min="0"
              step="1"
              placeholder="Max"
              value={maxPriceInput}
              onChange={(e) => setDraftMaxPrice(e.target.value)}
              className="w-full rounded-sm border border-border bg-surface px-3 py-2 text-xs text-ink tabular-nums placeholder:text-muted"
            />
          </div>
        </div>
        <Button type="submit" variant="outline" size="sm" className="mt-3 w-full">
          Apply Price
        </Button>
      </form>

      {/* Brand */}
      <div className="border-t border-border pt-6">
        <h2 className="text-xs font-semibold tracking-[0.16em] uppercase text-ink">
          Studio / Brand
        </h2>
        <ul className="mt-3 space-y-1.5 text-sm">
          <li>
            <button
              type="button"
              onClick={() => updateParam({ brand: undefined })}
              className={`w-full rounded-sm px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                !brand ? "bg-stone font-medium text-ink" : "text-muted hover:text-ink"
              }`}
            >
              All Studios
            </button>
          </li>
          {BRAND_OPTIONS.map((b) => (
            <li key={b}>
              <button
                type="button"
                onClick={() => updateParam({ brand: b })}
                className={`w-full rounded-sm px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                  brand === b
                    ? "bg-forest font-medium text-canvas"
                    : "text-muted hover:bg-stone hover:text-ink"
                }`}
              >
                {b}
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* Availability & Featured */}
      <div className="space-y-3 border-t border-border pt-6">
        <label className="flex items-center gap-2.5 text-sm text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={inStock}
            onChange={(e) =>
              updateParam({ in_stock: e.target.checked ? "true" : undefined })
            }
            className="h-4 w-4 rounded-sm border-border accent-forest"
          />
          In stock only
        </label>

        <label className="flex items-center gap-2.5 text-sm text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={isFeatured}
            onChange={(e) =>
              updateParam({ is_featured: e.target.checked ? "true" : undefined })
            }
            className="h-4 w-4 rounded-sm border-border accent-forest"
          />
          Featured editions
        </label>
      </div>

      {hasActiveFilters && (
        <Button variant="ghost" size="sm" onClick={resetAllFilters} className="w-full">
          Reset all filters
        </Button>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      {/* Header */}
      <div className="border-b border-border pb-8">
        <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">
          Catalog
        </p>
        <div className="mt-2 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <h1 className="font-serif text-4xl tracking-tight text-ink sm:text-5xl">
              {category
                ? categoriesQuery.data?.find((c) => c.slug === category)?.name ?? "Collection"
                : "All Objects"}
            </h1>
            <p className="mt-2 text-sm text-muted">
              {productsQuery.isLoading
                ? "Loading catalog..."
                : `${totalCount} ${totalCount === 1 ? "object" : "objects"} available`}
            </p>
          </div>

          {/* Search & Sort Controls */}
          <div className="flex flex-wrap items-center gap-3">
            <form onSubmit={handleSearchSubmit} className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted" />
              <input
                type="search"
                aria-label="Search products"
                value={searchInput}
                onChange={(e) => setDraftSearch(e.target.value)}
                placeholder="Search objects..."
                className="w-56 rounded-sm border border-border bg-surface py-2 pr-3 pl-9 text-sm text-ink placeholder:text-muted sm:w-64"
              />
            </form>

            <label htmlFor="catalog-sort" className="sr-only">
              Sort products
            </label>
            <select
              id="catalog-sort"
              value={ordering}
              onChange={(e) => updateParam({ ordering: e.target.value })}
              className="rounded-sm border border-border bg-surface px-3 py-2 text-sm text-ink cursor-pointer"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setMobileFiltersOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 rounded-sm border border-border bg-surface px-3.5 py-2 text-sm font-medium text-ink lg:hidden cursor-pointer"
            >
              <SlidersHorizontal className="h-4 w-4" />
              Filters
            </button>
          </div>
        </div>

        {/* Active filter chips */}
        {hasActiveFilters && (
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {category && (
              <button
                type="button"
                onClick={() => updateParam({ category: undefined })}
                className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-stone px-2.5 py-1 text-xs text-ink hover:border-ink cursor-pointer"
              >
                Category: {category}
                <X className="h-3 w-3" />
              </button>
            )}
            {search && (
              <button
                type="button"
                onClick={() => {
                  setDraftSearch(null);
                  updateParam({ search: undefined });
                }}
                className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-stone px-2.5 py-1 text-xs text-ink hover:border-ink cursor-pointer"
              >
                Search: &ldquo;{search}&rdquo;
                <X className="h-3 w-3" />
              </button>
            )}
            {brand && (
              <button
                type="button"
                onClick={() => updateParam({ brand: undefined })}
                className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-stone px-2.5 py-1 text-xs text-ink hover:border-ink cursor-pointer"
              >
                Studio: {brand}
                <X className="h-3 w-3" />
              </button>
            )}
            {(minPrice || maxPrice) && (
              <button
                type="button"
                onClick={() => {
                  setDraftMinPrice(null);
                  setDraftMaxPrice(null);
                  updateParam({ min_price: undefined, max_price: undefined });
                }}
                className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-stone px-2.5 py-1 text-xs text-ink hover:border-ink cursor-pointer"
              >
                Price: ${minPrice || "0"} – ${maxPrice || "∞"}
                <X className="h-3 w-3" />
              </button>
            )}
            {inStock && (
              <button
                type="button"
                onClick={() => updateParam({ in_stock: undefined })}
                className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-stone px-2.5 py-1 text-xs text-ink hover:border-ink cursor-pointer"
              >
                In Stock
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main Content + Sidebar */}
      <div className="mt-10 grid gap-10 lg:grid-cols-12">
        <aside className="hidden lg:col-span-3 lg:block">{filterPanel}</aside>

        {mobileFiltersOpen && (
          <div className="rounded-sm border border-border bg-surface p-6 lg:hidden">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-serif text-xl text-ink">Filter Collection</h2>
              <button
                type="button"
                aria-label="Close filters"
                onClick={() => setMobileFiltersOpen(false)}
                className="p-1 text-muted hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {filterPanel}
          </div>
        )}

        <div className="lg:col-span-9">
          {productsQuery.isLoading ? (
            <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <ProductCardSkeleton key={idx} />
              ))}
            </div>
          ) : productsQuery.isError ? (
            <ErrorFallback
              error={productsQuery.error}
              title="Could not load products"
              onRetry={() => void productsQuery.refetch()}
            />
          ) : productsQuery.data && productsQuery.data.results.length === 0 ? (
            <EmptyState
              icon={<Search className="h-5 w-5" />}
              title="No matching objects found"
              description="Try broadening your price range, clearing search keywords, or exploring another studio."
              action={
                <Button variant="outline" size="sm" onClick={resetAllFilters}>
                  Clear all filters
                </Button>
              }
            />
          ) : (
            <>
              <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
                {productsQuery.data?.results.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>

              {totalPages > 1 && (
                <nav
                  aria-label="Catalog pagination"
                  className="mt-12 flex items-center justify-between border-t border-border pt-6"
                >
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => updateParam({ page: String(page - 1) })}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Previous
                  </Button>

                  <span className="text-xs font-medium tabular-nums text-muted">
                    Page {page} of {totalPages}
                  </span>

                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => updateParam({ page: String(page + 1) })}
                  >
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </nav>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
