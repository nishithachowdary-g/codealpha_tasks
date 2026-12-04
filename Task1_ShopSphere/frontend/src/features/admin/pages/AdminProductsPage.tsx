import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Trash2, Upload, X } from "lucide-react";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { invalidateInventoryQueries } from "@/app/queryClient";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorFallback } from "@/components/ui/ErrorFallback";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  createAdminProduct,
  createAdminVariant,
  deleteAdminProduct,
  deleteAdminProductImage,
  deleteAdminVariant,
  fetchAdminCategories,
  fetchAdminProducts,
  patchAdminProductImage,
  updateAdminProduct,
  updateAdminVariant,
  uploadAdminProductImage,
  type AdminCategoryRecord,
  type AdminProductRecord,
} from "@/features/admin/api/adminApi";
import { ApiError } from "@/lib/apiClient";
import { formatPrice, resolveMediaUrl } from "@/lib/formatters";

export function AdminProductsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const search = searchParams.get("search") ?? "";
  const stockStatus = searchParams.get("stock_status") ?? "";
  const category = searchParams.get("category") ?? "";
  const page = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);

  const [draftSearch, setDraftSearch] = useState<string | null>(null);
  const searchInput = draftSearch ?? search;

  const [editingProductId, setEditingProductId] = useState<string | "new" | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ["admin", "categories"],
    queryFn: fetchAdminCategories,
  });

  const productsQuery = useQuery({
    queryKey: ["admin", "products", { search, stockStatus, category, page }],
    queryFn: () =>
      fetchAdminProducts({
        search: search || undefined,
        stock_status: stockStatus || undefined,
        category: category || undefined,
        page,
      }),
  });

  const refreshCatalog = async (notice?: string) => {
    if (notice) setActionNotice(notice);
    await invalidateInventoryQueries(queryClient);
  };

  const deleteProdMutation = useMutation({
    mutationFn: deleteAdminProduct,
    onSuccess: async () => {
      await refreshCatalog("Product removed.");
    },
  });

  const updateFilter = (updates: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(updates)) {
      if (!v) next.delete(k);
      else next.set(k, v);
    }
    if (!("page" in updates)) next.delete("page");
    setSearchParams(next);
  };

  const activeEditingProduct =
    editingProductId && editingProductId !== "new"
      ? productsQuery.data?.results.find((p) => p.id === editingProductId) ?? null
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">Catalog</p>
          <h1 className="mt-1 font-serif text-4xl text-ink">Products &amp; Inventory</h1>
        </div>

        <Button
          size="sm"
          onClick={() => {
            setActionNotice(null);
            setEditingProductId("new");
          }}
        >
          <Plus className="h-4 w-4" />
          New Product
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const val = searchInput.trim();
            setDraftSearch(null);
            updateFilter({ search: val || undefined });
          }}
          className="relative flex items-center"
        >
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted" />
          <input
            type="search"
            aria-label="Search admin products"
            value={searchInput}
            onChange={(e) => setDraftSearch(e.target.value)}
            placeholder="Search name, brand, or SKU..."
            className="w-60 rounded-sm border border-border bg-surface py-2 pr-3 pl-9 text-sm text-ink"
          />
        </form>

        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => updateFilter({ category: e.target.value || undefined })}
          className="rounded-sm border border-border bg-surface px-3 py-2 text-sm text-ink"
        >
          <option value="">All Categories</option>
          {categoriesQuery.data?.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by stock status"
          value={stockStatus}
          onChange={(e) => updateFilter({ stock_status: e.target.value || undefined })}
          className="rounded-sm border border-border bg-surface px-3 py-2 text-sm text-ink"
        >
          <option value="">All Stock Levels</option>
          <option value="in">In Stock (&gt; 0)</option>
          <option value="low">Low Stock (1–5)</option>
          <option value="out">Out of Stock (0)</option>
        </select>
      </div>

      {actionNotice && (
        <p className="rounded-sm border border-[#1E6B47]/30 bg-[#1E6B47]/5 px-4 py-2 text-xs text-[#1E6B47]">
          {actionNotice}
        </p>
      )}

      {/* Product Editor Drawer/Panel */}
      {editingProductId && (
        <ProductEditorPanel
          key={editingProductId}
          product={activeEditingProduct}
          categories={categoriesQuery.data ?? []}
          onClose={() => setEditingProductId(null)}
          onChanged={refreshCatalog}
        />
      )}

      {/* List */}
      {productsQuery.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : productsQuery.isError ? (
        <ErrorFallback
          error={productsQuery.error}
          onRetry={() => void productsQuery.refetch()}
        />
      ) : productsQuery.data?.results.length === 0 ? (
        <EmptyState
          title="No products match your filters"
          description="Clear search or stock filters, or create a new product edition."
        />
      ) : (
        <div className="space-y-3">
          {productsQuery.data?.results.map((prod) => {
            const thumb = resolveMediaUrl(prod.images[0]?.image);
            return (
              <div
                key={prod.id}
                className="flex flex-col justify-between gap-4 rounded-sm border border-border bg-surface p-4 sm:flex-row sm:items-center"
              >
                <div className="flex items-center gap-4">
                  <div className="h-16 w-14 shrink-0 overflow-hidden rounded-sm border border-border bg-stone">
                    {thumb && (
                      <img src={thumb} alt={prod.name} className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-ink">{prod.name}</h2>
                      {!prod.is_active && (
                        <span className="rounded-sm bg-stone px-2 py-0.5 text-[10px] font-medium uppercase text-muted">
                          Archived
                        </span>
                      )}
                      {prod.total_stock === 0 ? (
                        <span className="rounded-sm bg-[#A63A3A]/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#A63A3A]">
                          Out of stock
                        </span>
                      ) : prod.total_stock <= 5 ? (
                        <span className="rounded-sm bg-bronze-soft px-2 py-0.5 text-[10px] font-semibold uppercase text-bronze">
                          Low stock ({prod.total_stock})
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      {prod.category_name} &middot; {prod.variants.length} variant(s) &middot; Total
                      stock: <span className="tabular-nums font-medium">{prod.total_stock}</span>
                    </p>
                    {prod.variants.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {prod.variants.map((variant) => (
                          <span
                            key={variant.id}
                            className="rounded-sm border border-border bg-canvas px-2 py-0.5 text-[11px] text-muted tabular-nums"
                          >
                            <span className="font-mono text-ink">{variant.sku}</span>:{" "}
                            {variant.stock_qty}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <span className="text-sm font-semibold tabular-nums text-ink">
                    {formatPrice(prod.base_price)}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setEditingProductId(prod.id)}
                  >
                    Edit &amp; Stock
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Delete ${prod.name}`}
                    onClick={() => {
                      if (window.confirm(`Delete "${prod.name}"?`)) {
                        deleteProdMutation.mutate(prod.id);
                      }
                    }}
                  >
                    <Trash2 className="h-4 w-4 text-muted hover:text-[#A63A3A]" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ProductEditorPanel({
  product,
  categories,
  onClose,
  onChanged,
}: {
  product: AdminProductRecord | null;
  categories: AdminCategoryRecord[];
  onClose: () => void;
  onChanged: (notice?: string) => Promise<void>;
}) {
  const isNew = product === null;
  const [name, setName] = useState(product?.name ?? "");
  const [slug, setSlug] = useState(product?.slug ?? "");
  const [categoryId, setCategoryId] = useState(product?.category ?? categories[0]?.id ?? "");
  const [brand, setBrand] = useState(product?.brand ?? "");
  const [subtitle, setSubtitle] = useState(product?.subtitle ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [basePrice, setBasePrice] = useState(product?.base_price ?? "");
  const [isFeatured, setIsFeatured] = useState(product?.is_featured ?? false);
  const [isActive, setIsActive] = useState(product?.is_active ?? true);

  // Initial variant fields when creating new product
  const [initSku, setInitSku] = useState("");
  const [initLabel, setInitLabel] = useState("Standard");
  const [initStock, setInitStock] = useState(10);

  // Add variant fields when editing existing product
  const [newSku, setNewSku] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newPrice, setNewPrice] = useState(product?.base_price ?? "");
  const [newStock, setNewStock] = useState(5);

  const [variantStockDraft, setVariantStockDraft] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleProductSave = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (isNew) {
        await createAdminProduct({
          category: categoryId,
          name: name.trim(),
          slug: slug.trim() || undefined,
          subtitle: subtitle.trim(),
          description: description.trim(),
          brand: brand.trim(),
          base_price: basePrice,
          is_featured: isFeatured,
          is_active: isActive,
          variants: initSku.trim()
            ? [
                {
                  sku: initSku.trim(),
                  label: initLabel.trim() || "Standard",
                  price: basePrice,
                  stock_qty: initStock,
                  is_default: true,
                },
              ]
            : undefined,
        });
        await onChanged("Product created.");
        onClose();
      } else {
        await updateAdminProduct(product.id, {
          category: categoryId,
          name: name.trim(),
          slug: slug.trim(),
          subtitle: subtitle.trim(),
          description: description.trim(),
          brand: brand.trim(),
          base_price: basePrice,
          is_featured: isFeatured,
          is_active: isActive,
        });
        await onChanged("Product updated.");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save product.");
    } finally {
      setBusy(false);
    }
  };

  const handleVariantStockSave = async (variantId: string, stockQty: number) => {
    if (!product) return;
    setError(null);
    try {
      await updateAdminVariant(product.id, variantId, { stock_qty: Math.max(0, stockQty) });
      await onChanged("Variant stock updated.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update variant stock.");
    }
  };

  const handleAddVariant = async (event: FormEvent) => {
    event.preventDefault();
    if (!product) return;
    setError(null);
    try {
      await createAdminVariant(product.id, {
        sku: newSku.trim(),
        label: newLabel.trim(),
        price: newPrice || product.base_price,
        stock_qty: newStock,
      });
      setNewSku("");
      setNewLabel("");
      await onChanged("Variant added.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add variant.");
    }
  };

  const handleImageUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !product) return;
    setError(null);
    const fd = new FormData();
    fd.append("image", file);
    fd.append("alt_text", product.name);
    if (product.images.length === 0) {
      fd.append("is_primary", "true");
    }
    try {
      await uploadAdminProductImage(product.id, fd);
      await onChanged("Image uploaded.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Image upload failed.");
    } finally {
      event.target.value = "";
    }
  };

  return (
    <section className="rounded-sm border border-forest/35 bg-surface p-6 shadow-xs">
      <div className="flex items-center justify-between border-b border-border pb-4">
        <h2 className="font-serif text-2xl text-ink">
          {isNew ? "Create New Product" : `Edit: ${product.name}`}
        </h2>
        <button
          type="button"
          aria-label="Close product editor"
          onClick={onClose}
          className="p-1 text-muted hover:text-ink cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/5 px-3 py-2 text-xs text-[#A63A3A]">
          {error}
        </p>
      )}

      <form onSubmit={(e) => void handleProductSave(e)} className="mt-5 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="prod-name" className="block text-xs font-medium text-muted">
            Product Name
          </label>
          <input
            id="prod-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
          />
        </div>

        <div>
          <label htmlFor="prod-slug" className="block text-xs font-medium text-muted">
            Slug (optional on create)
          </label>
          <input
            id="prod-slug"
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
          />
        </div>

        <div>
          <label htmlFor="prod-cat" className="block text-xs font-medium text-muted">
            Category
          </label>
          <select
            id="prod-cat"
            required
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="prod-price" className="block text-xs font-medium text-muted">
            Base Price (USD)
          </label>
          <input
            id="prod-price"
            type="number"
            min="0"
            step="0.01"
            required
            value={basePrice}
            onChange={(e) => setBasePrice(e.target.value)}
            className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink tabular-nums"
          />
        </div>

        <div>
          <label htmlFor="prod-brand" className="block text-xs font-medium text-muted">
            Brand / Studio
          </label>
          <input
            id="prod-brand"
            type="text"
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
          />
        </div>

        <div>
          <label htmlFor="prod-sub" className="block text-xs font-medium text-muted">
            Subtitle
          </label>
          <input
            id="prod-sub"
            type="text"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="prod-desc" className="block text-xs font-medium text-muted">
            Description
          </label>
          <textarea
            id="prod-desc"
            rows={3}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
          />
        </div>

        {isNew && (
          <>
            <div>
              <label htmlFor="init-sku" className="block text-xs font-medium text-muted">
                Initial Variant SKU
              </label>
              <input
                id="init-sku"
                type="text"
                placeholder="e.g. LUM-ARC-01"
                value={initSku}
                onChange={(e) => setInitSku(e.target.value)}
                className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="init-label" className="block text-xs font-medium text-muted">
                  Edition Label
                </label>
                <input
                  id="init-label"
                  type="text"
                  value={initLabel}
                  onChange={(e) => setInitLabel(e.target.value)}
                  className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                />
              </div>
              <div>
                <label htmlFor="init-stock" className="block text-xs font-medium text-muted">
                  Initial Stock
                </label>
                <input
                  id="init-stock"
                  type="number"
                  min={0}
                  value={initStock}
                  onChange={(e) => setInitStock(Number(e.target.value))}
                  className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink tabular-nums"
                />
              </div>
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center gap-6 sm:col-span-2">
          <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="accent-forest"
            />
            Published (Active)
          </label>
          <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={isFeatured}
              onChange={(e) => setIsFeatured(e.target.checked)}
              className="accent-forest"
            />
            Featured on Landing
          </label>
        </div>

        <div className="flex gap-3 sm:col-span-2">
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Saving..." : isNew ? "Create Product" : "Save Changes"}
          </Button>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </form>

      {/* Variants & Images Management (existing products) */}
      {!isNew && product && (
        <div className="mt-8 grid gap-8 border-t border-border pt-6 lg:grid-cols-2">
          {/* Variants */}
          <div>
            <h3 className="text-xs font-semibold tracking-[0.14em] uppercase text-ink">
              Variants &amp; Inventory
            </h3>
            <ul className="mt-3 space-y-2.5">
              {product.variants.map((v) => {
                const draftQty = variantStockDraft[v.id] ?? v.stock_qty;
                return (
                  <li
                    key={v.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-canvas p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-ink">{v.label}</p>
                      <p className="text-muted">
                        {v.sku} &middot; {formatPrice(v.price)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        aria-label={`Stock for ${v.sku}`}
                        value={draftQty}
                        onChange={(e) =>
                          setVariantStockDraft((prev) => ({
                            ...prev,
                            [v.id]: Number(e.target.value),
                          }))
                        }
                        className="w-20 rounded-sm border border-border bg-surface px-2 py-1 text-xs tabular-nums text-ink"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleVariantStockSave(v.id, draftQty)}
                      >
                        Update
                      </Button>
                      {product.variants.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Delete variant ${v.sku}`}
                          onClick={async () => {
                            await deleteAdminVariant(product.id, v.id);
                            await onChanged("Variant removed.");
                          }}
                          className="p-1 text-muted hover:text-[#A63A3A] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>

            <form onSubmit={(e) => void handleAddVariant(e)} className="mt-4 grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                placeholder="New SKU"
                value={newSku}
                onChange={(e) => setNewSku(e.target.value)}
                className="rounded-sm border border-border bg-canvas px-2.5 py-1.5 text-xs text-ink"
              />
              <input
                type="text"
                required
                placeholder="Edition label"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                className="rounded-sm border border-border bg-canvas px-2.5 py-1.5 text-xs text-ink"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Price"
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                className="rounded-sm border border-border bg-canvas px-2.5 py-1.5 text-xs text-ink tabular-nums"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  placeholder="Stock"
                  value={newStock}
                  onChange={(e) => setNewStock(Number(e.target.value))}
                  className="w-full rounded-sm border border-border bg-canvas px-2.5 py-1.5 text-xs text-ink tabular-nums"
                />
                <Button type="submit" variant="outline" size="sm">
                  Add
                </Button>
              </div>
            </form>
          </div>

          {/* Images */}
          <div>
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-[0.14em] uppercase text-ink">
                Studio Images (JPEG/PNG/WEBP, max 5 MB)
              </h3>
              <label className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-ink hover:border-ink cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                Upload
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleImageUpload(e)}
                  className="sr-only"
                />
              </label>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-3">
              {product.images.map((img) => {
                const url = resolveMediaUrl(img.image);
                return (
                  <div
                    key={img.id}
                    className="group relative overflow-hidden rounded-sm border border-border bg-stone"
                  >
                    {url && (
                      <img
                        src={url}
                        alt={img.alt_text || product.name}
                        className="aspect-[3/4] w-full object-cover"
                      />
                    )}
                    <div className="flex items-center justify-between gap-1 bg-canvas/95 px-2 py-1 text-[10px]">
                      {img.is_primary ? (
                        <span className="font-semibold text-forest">Primary</span>
                      ) : (
                        <button
                          type="button"
                          onClick={async () => {
                            await patchAdminProductImage(product.id, img.id, { is_primary: true });
                            await onChanged("Primary image updated.");
                          }}
                          className="text-muted hover:text-ink cursor-pointer"
                        >
                          Set primary
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Delete product image"
                        onClick={async () => {
                          await deleteAdminProductImage(product.id, img.id);
                          await onChanged("Image removed.");
                        }}
                        className="text-muted hover:text-[#A63A3A] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
