import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorFallback } from "@/components/ui/ErrorFallback";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  createAdminCategory,
  deleteAdminCategory,
  fetchAdminCategories,
  updateAdminCategory,
} from "@/features/admin/api/adminApi";
import { ApiError } from "@/lib/apiClient";

export function AdminCategoriesPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [parentId, setParentId] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ["admin", "categories"],
    queryFn: fetchAdminCategories,
  });

  const refresh = async (msg: string) => {
    setError(null);
    setNotice(msg);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "categories"] }),
      queryClient.invalidateQueries({ queryKey: ["categories"] }),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: createAdminCategory,
    onSuccess: async () => {
      setName("");
      setSlug("");
      setParentId("");
      setDescription("");
      await refresh("Category created.");
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : "Create failed."),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateAdminCategory(id, { is_active: isActive }),
    onSuccess: async () => refresh("Category updated."),
    onError: (err) => setError(err instanceof ApiError ? err.message : "Update failed."),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteAdminCategory,
    onSuccess: async () => refresh("Category deleted."),
    onError: (err) => setError(err instanceof ApiError ? err.message : "Delete failed."),
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    createMutation.mutate({
      name: name.trim(),
      slug: slug.trim() || undefined,
      parent: parentId || null,
      description: description.trim(),
      is_active: true,
    });
  };

  const categories = categoriesQuery.data ?? [];

  return (
    <div className="space-y-8">
      <div className="border-b border-border pb-6">
        <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">Taxonomy</p>
        <h1 className="mt-1 font-serif text-4xl text-ink">Categories &amp; Subcategories</h1>
      </div>

      {error && (
        <p role="alert" className="rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/5 px-4 py-2 text-xs text-[#A63A3A]">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded-sm border border-[#1E6B47]/30 bg-[#1E6B47]/5 px-4 py-2 text-xs text-[#1E6B47]">
          {notice}
        </p>
      )}

      <div className="grid gap-8 lg:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-sm border border-border bg-surface p-6 lg:col-span-5"
        >
          <h2 className="font-serif text-2xl text-ink">Add Category</h2>

          <div>
            <label htmlFor="cat-name" className="block text-xs font-medium text-muted">
              Name
            </label>
            <input
              id="cat-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>

          <div>
            <label htmlFor="cat-slug" className="block text-xs font-medium text-muted">
              Slug (optional)
            </label>
            <input
              id="cat-slug"
              type="text"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>

          <div>
            <label htmlFor="cat-parent" className="block text-xs font-medium text-muted">
              Parent Category (optional)
            </label>
            <select
              id="cat-parent"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
            >
              <option value="">Top-level Category</option>
              {categories
                .filter((c) => !c.parent)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label htmlFor="cat-desc" className="block text-xs font-medium text-muted">
              Description
            </label>
            <textarea
              id="cat-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>

          <Button type="submit" size="sm" disabled={createMutation.isPending}>
            <Plus className="h-4 w-4" />
            {createMutation.isPending ? "Creating..." : "Create Category"}
          </Button>
        </form>

        <div className="lg:col-span-7">
          {categoriesQuery.isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : categoriesQuery.isError ? (
            <ErrorFallback
              error={categoriesQuery.error}
              onRetry={() => void categoriesQuery.refetch()}
            />
          ) : (
            <ul className="space-y-3">
              {categories.map((cat) => (
                <li
                  key={cat.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-sm border border-border bg-surface p-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-ink">{cat.name}</span>
                      {cat.parent_name && (
                        <span className="rounded-sm bg-stone px-2 py-0.5 text-[11px] text-muted">
                          under {cat.parent_name}
                        </span>
                      )}
                      {!cat.is_active && (
                        <span className="rounded-sm bg-[#A63A3A]/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#A63A3A]">
                          Hidden
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted tabular-nums">
                      /{cat.slug} &middot; {cat.product_count} products
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        toggleMutation.mutate({ id: cat.id, isActive: !cat.is_active })
                      }
                    >
                      {cat.is_active ? "Hide" : "Activate"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${cat.name}`}
                      onClick={() => deleteMutation.mutate(cat.id)}
                    >
                      <Trash2 className="h-4 w-4 text-muted hover:text-[#A63A3A]" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
