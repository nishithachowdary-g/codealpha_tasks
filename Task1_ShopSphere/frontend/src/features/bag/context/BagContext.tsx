import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useOptionalAuth } from "@/features/auth/context/useAuth";
import {
  addServerCartItem,
  clearServerCart,
  fetchServerCart,
  mergeGuestCart,
  removeServerCartItem,
  updateServerCartItem,
} from "@/features/bag/api/bagApi";
import { BagContext, type BagContextValue, type BagItem } from "@/features/bag/context/useBag";
import { ApiError } from "@/lib/apiClient";
import type { ServerCart } from "@/types/api";

const STORAGE_KEY = "shopsphere_local_bag_v1";

function loadGuestBag(): BagItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as Partial<BagItem>[]).map((entry) => ({
      id: entry.id ?? entry.variantId ?? "",
      variantId: entry.variantId ?? "",
      productSlug: entry.productSlug ?? "",
      productName: entry.productName ?? "",
      brand: entry.brand ?? "",
      variantLabel: entry.variantLabel ?? "",
      sku: entry.sku ?? "",
      unitPrice: Number(entry.unitPrice ?? 0),
      maxStock: Number(entry.maxStock ?? 0),
      isAvailable: entry.isAvailable ?? true,
      imageUrl: entry.imageUrl ?? null,
      quantity: Number(entry.quantity ?? 1),
    }));
  } catch {
    return [];
  }
}

function saveGuestBag(items: BagItem[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function clearGuestBag(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function mapServerCartItems(cart: ServerCart | undefined): BagItem[] {
  if (!cart) return [];
  return cart.items.map((item) => ({
    id: item.id,
    variantId: item.variant_id,
    productSlug: item.product_slug,
    productName: item.product_name,
    brand: item.brand,
    variantLabel: item.variant_label,
    sku: item.sku,
    unitPrice: Number.parseFloat(item.unit_price),
    maxStock: item.stock_qty,
    isAvailable: item.is_available,
    imageUrl: item.image_url,
    quantity: item.quantity,
  }));
}

export function BagProvider({ children }: { children: ReactNode }) {
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const queryClient = useQueryClient();

  const [guestItems, setGuestItems] = useState<BagItem[]>(loadGuestBag);
  const [isOpen, setIsOpen] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [notices, setNotices] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const mergedForUserRef = useRef<string | null>(null);

  const serverCartQuery = useQuery({
    queryKey: ["cart", user?.id],
    queryFn: fetchServerCart,
    enabled: Boolean(user),
  });

  useEffect(() => {
    if (!user) {
      saveGuestBag(guestItems);
    }
  }, [guestItems, user]);

  useEffect(() => {
    if (!user) {
      mergedForUserRef.current = null;
      return;
    }
    if (mergedForUserRef.current === user.id) {
      return;
    }
    mergedForUserRef.current = user.id;

    const localItems = loadGuestBag();
    if (localItems.length === 0) {
      return;
    }

    let active = true;
    void (async () => {
      try {
        const merged = await mergeGuestCart(
          localItems.map((i) => ({ variant_id: i.variantId, quantity: i.quantity })),
        );
        if (!active) return;
        clearGuestBag();
        setGuestItems([]);
        queryClient.setQueryData(["cart", user.id], merged);
        if (merged.notices?.length) {
          setNotices(merged.notices);
        }
      } catch (err) {
        if (!active) return;
        setErrorMessage(
          err instanceof ApiError ? err.message : "Could not merge your guest bag.",
        );
      }
    })();

    return () => {
      active = false;
    };
  }, [user, queryClient]);

  const openBag = useCallback(() => setIsOpen(true), []);
  const closeBag = useCallback(() => setIsOpen(false), []);
  const clearError = useCallback(() => setErrorMessage(null), []);
  const dismissNotices = useCallback(() => setNotices([]), []);

  const refreshBag = useCallback(async () => {
    if (user) {
      await queryClient.invalidateQueries({ queryKey: ["cart", user.id] });
    }
  }, [user, queryClient]);

  const addItem = useCallback(
    async (
      incoming: Omit<BagItem, "id" | "quantity" | "isAvailable"> & { isAvailable?: boolean },
      quantity = 1,
    ) => {
      setErrorMessage(null);
      if (incoming.maxStock <= 0 || quantity <= 0) return;

      if (user) {
        setIsMutating(true);
        try {
          const updated = await addServerCartItem(incoming.variantId, quantity);
          queryClient.setQueryData(["cart", user.id], updated);
          setIsOpen(true);
        } catch (err) {
          setErrorMessage(
            err instanceof ApiError ? err.message : "Could not add item to bag.",
          );
          setIsOpen(true);
        } finally {
          setIsMutating(false);
        }
        return;
      }

      setGuestItems((prev) => {
        const existing = prev.find((item) => item.variantId === incoming.variantId);
        if (existing) {
          const nextQty = Math.min(existing.quantity + quantity, incoming.maxStock);
          return prev.map((item) =>
            item.variantId === incoming.variantId
              ? { ...item, ...incoming, id: incoming.variantId, isAvailable: true, quantity: nextQty }
              : item,
          );
        }
        return [
          ...prev,
          {
            ...incoming,
            id: incoming.variantId,
            isAvailable: true,
            quantity: Math.min(quantity, incoming.maxStock),
          },
        ];
      });
      setIsOpen(true);
    },
    [user, queryClient],
  );

  const updateQuantity = useCallback(
    async (itemIdOrVariantId: string, quantity: number) => {
      setErrorMessage(null);
      if (user) {
        setIsMutating(true);
        try {
          const updated = await updateServerCartItem(itemIdOrVariantId, Math.max(0, quantity));
          queryClient.setQueryData(["cart", user.id], updated);
        } catch (err) {
          setErrorMessage(
            err instanceof ApiError ? err.message : "Could not update item quantity.",
          );
        } finally {
          setIsMutating(false);
        }
        return;
      }

      setGuestItems((prev) => {
        if (quantity <= 0) {
          return prev.filter(
            (item) => item.id !== itemIdOrVariantId && item.variantId !== itemIdOrVariantId,
          );
        }
        return prev.map((item) =>
          item.id === itemIdOrVariantId || item.variantId === itemIdOrVariantId
            ? { ...item, quantity: Math.min(quantity, item.maxStock) }
            : item,
        );
      });
    },
    [user, queryClient],
  );

  const removeItem = useCallback(
    async (itemIdOrVariantId: string) => {
      setErrorMessage(null);
      if (user) {
        setIsMutating(true);
        try {
          const updated = await removeServerCartItem(itemIdOrVariantId);
          queryClient.setQueryData(["cart", user.id], updated);
        } catch (err) {
          setErrorMessage(
            err instanceof ApiError ? err.message : "Could not remove item from bag.",
          );
        } finally {
          setIsMutating(false);
        }
        return;
      }

      setGuestItems((prev) =>
        prev.filter(
          (item) => item.id !== itemIdOrVariantId && item.variantId !== itemIdOrVariantId,
        ),
      );
    },
    [user, queryClient],
  );

  const clearBag = useCallback(async () => {
    setErrorMessage(null);
    if (user) {
      setIsMutating(true);
      try {
        const updated = await clearServerCart();
        queryClient.setQueryData(["cart", user.id], updated);
      } catch (err) {
        setErrorMessage(err instanceof ApiError ? err.message : "Could not clear bag.");
      } finally {
        setIsMutating(false);
      }
      return;
    }
    setGuestItems([]);
  }, [user, queryClient]);

  const items = useMemo(
    () => (user ? mapServerCartItems(serverCartQuery.data) : guestItems),
    [user, serverCartQuery.data, guestItems],
  );

  const totalCount = useMemo(
    () =>
      user
        ? (serverCartQuery.data?.item_count ?? 0)
        : guestItems.reduce((acc, item) => acc + item.quantity, 0),
    [user, serverCartQuery.data, guestItems],
  );

  const subtotal = useMemo(
    () =>
      user
        ? Number.parseFloat(serverCartQuery.data?.subtotal ?? "0")
        : guestItems.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0),
    [user, serverCartQuery.data, guestItems],
  );

  const hasStockIssues = Boolean(user && serverCartQuery.data?.has_stock_issues);

  const value = useMemo<BagContextValue>(
    () => ({
      items,
      isOpen,
      isSyncing: isMutating || (Boolean(user) && serverCartQuery.isFetching),
      isAuthenticatedBag: Boolean(user),
      totalCount,
      subtotal,
      hasStockIssues,
      notices,
      errorMessage,
      clearError,
      dismissNotices,
      openBag,
      closeBag,
      addItem,
      updateQuantity,
      removeItem,
      clearBag,
      refreshBag,
    }),
    [
      items,
      isOpen,
      isMutating,
      user,
      serverCartQuery.isFetching,
      totalCount,
      subtotal,
      hasStockIssues,
      notices,
      errorMessage,
      clearError,
      dismissNotices,
      openBag,
      closeBag,
      addItem,
      updateQuantity,
      removeItem,
      clearBag,
      refreshBag,
    ],
  );

  return <BagContext.Provider value={value}>{children}</BagContext.Provider>;
}
