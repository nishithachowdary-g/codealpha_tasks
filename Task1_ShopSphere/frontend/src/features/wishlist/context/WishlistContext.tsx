import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, type ReactNode } from "react";
import { useOptionalAuth } from "@/features/auth/context/useAuth";
import {
  addToWishlist,
  fetchWishlist,
  removeFromWishlist,
} from "@/features/wishlist/api/wishlistApi";
import {
  WishlistContext,
  type WishlistContextValue,
} from "@/features/wishlist/context/useWishlist";

export function WishlistProvider({ children }: { children: ReactNode }) {
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const queryClient = useQueryClient();

  const wishlistQuery = useQuery({
    queryKey: ["wishlist", user?.id],
    queryFn: fetchWishlist,
    enabled: Boolean(user),
  });

  const items = useMemo(() => (user ? (wishlistQuery.data ?? []) : []), [user, wishlistQuery.data]);

  const wishlistedIds = useMemo(
    () => new Set(items.map((item) => item.id)),
    [items],
  );

  const isWishlisted = useCallback(
    (productId: string) => wishlistedIds.has(productId),
    [wishlistedIds],
  );

  const toggleWishlist = useCallback(
    async (productId: string): Promise<boolean> => {
      if (!user) {
        return false;
      }
      if (wishlistedIds.has(productId)) {
        await removeFromWishlist(productId);
      } else {
        await addToWishlist(productId);
      }
      await queryClient.invalidateQueries({ queryKey: ["wishlist", user.id] });
      return true;
    },
    [user, wishlistedIds, queryClient],
  );

  const removeItem = useCallback(
    async (productId: string) => {
      if (!user) return;
      await removeFromWishlist(productId);
      await queryClient.invalidateQueries({ queryKey: ["wishlist", user.id] });
    },
    [user, queryClient],
  );

  const refetch = useCallback(async () => {
    if (!user) return;
    await wishlistQuery.refetch();
  }, [user, wishlistQuery]);

  const value = useMemo<WishlistContextValue>(
    () => ({
      items,
      isLoading: Boolean(user) && wishlistQuery.isLoading,
      isError: Boolean(user) && wishlistQuery.isError,
      error: wishlistQuery.error,
      isWishlisted,
      toggleWishlist,
      removeItem,
      refetch,
    }),
    [
      items,
      user,
      wishlistQuery.isLoading,
      wishlistQuery.isError,
      wishlistQuery.error,
      isWishlisted,
      toggleWishlist,
      removeItem,
      refetch,
    ],
  );

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}
