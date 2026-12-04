import { createContext, useContext } from "react";

export interface BagItem {
  id: string;
  variantId: string;
  productSlug: string;
  productName: string;
  brand: string;
  variantLabel: string;
  sku: string;
  unitPrice: number;
  maxStock: number;
  isAvailable: boolean;
  imageUrl: string | null;
  quantity: number;
}

export interface BagContextValue {
  items: BagItem[];
  isOpen: boolean;
  isSyncing: boolean;
  isAuthenticatedBag: boolean;
  totalCount: number;
  subtotal: number;
  hasStockIssues: boolean;
  notices: string[];
  errorMessage: string | null;
  clearError: () => void;
  dismissNotices: () => void;
  openBag: () => void;
  closeBag: () => void;
  addItem: (
    item: Omit<BagItem, "id" | "quantity" | "isAvailable"> & { isAvailable?: boolean },
    quantity?: number,
  ) => Promise<void>;
  updateQuantity: (itemIdOrVariantId: string, quantity: number) => Promise<void>;
  removeItem: (itemIdOrVariantId: string) => Promise<void>;
  clearBag: () => Promise<void>;
  refreshBag: () => Promise<void>;
}

export const BagContext = createContext<BagContextValue | null>(null);

export function useBag(): BagContextValue {
  const ctx = useContext(BagContext);
  if (!ctx) {
    throw new Error("useBag must be used inside BagProvider.");
  }
  return ctx;
}
