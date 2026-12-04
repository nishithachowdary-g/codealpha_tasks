import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter } from "react-router-dom";
import { MainLayout } from "@/components/layout/MainLayout";
import { RouteFallback } from "@/components/ui/RouteFallback";
import { RequireAdmin } from "@/features/admin/components/RequireAdmin";

const LandingPage = lazy(() =>
  import("@/features/catalog/pages/LandingPage").then((m) => ({ default: m.LandingPage })),
);
const CatalogPage = lazy(() =>
  import("@/features/catalog/pages/CatalogPage").then((m) => ({ default: m.CatalogPage })),
);
const ProductDetailPage = lazy(() =>
  import("@/features/catalog/pages/ProductDetailPage").then((m) => ({
    default: m.ProductDetailPage,
  })),
);
const WishlistPage = lazy(() =>
  import("@/features/wishlist/pages/WishlistPage").then((m) => ({ default: m.WishlistPage })),
);
const CheckoutPage = lazy(() =>
  import("@/features/checkout/pages/CheckoutPage").then((m) => ({ default: m.CheckoutPage })),
);
const OrdersPage = lazy(() =>
  import("@/features/orders/pages/OrdersPage").then((m) => ({ default: m.OrdersPage })),
);
const OrderDetailPage = lazy(() =>
  import("@/features/orders/pages/OrderDetailPage").then((m) => ({
    default: m.OrderDetailPage,
  })),
);
const LoginPage = lazy(() =>
  import("@/features/auth/pages/LoginPage").then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import("@/features/auth/pages/RegisterPage").then((m) => ({ default: m.RegisterPage })),
);
const AccountPage = lazy(() =>
  import("@/features/auth/pages/AccountPage").then((m) => ({ default: m.AccountPage })),
);
const NotFoundPage = lazy(() =>
  import("@/app/NotFoundPage").then((m) => ({ default: m.NotFoundPage })),
);

const AdminLayout = lazy(() =>
  import("@/features/admin/components/AdminLayout").then((m) => ({ default: m.AdminLayout })),
);
const AdminOverviewPage = lazy(() =>
  import("@/features/admin/pages/AdminOverviewPage").then((m) => ({
    default: m.AdminOverviewPage,
  })),
);
const AdminProductsPage = lazy(() =>
  import("@/features/admin/pages/AdminProductsPage").then((m) => ({
    default: m.AdminProductsPage,
  })),
);
const AdminCategoriesPage = lazy(() =>
  import("@/features/admin/pages/AdminCategoriesPage").then((m) => ({
    default: m.AdminCategoriesPage,
  })),
);
const AdminOrdersPage = lazy(() =>
  import("@/features/admin/pages/AdminOrdersPage").then((m) => ({ default: m.AdminOrdersPage })),
);
const AdminCustomersPage = lazy(() =>
  import("@/features/admin/pages/AdminCustomersPage").then((m) => ({
    default: m.AdminCustomersPage,
  })),
);

function withSuspense(node: ReactNode) {
  return <Suspense fallback={<RouteFallback />}>{node}</Suspense>;
}

export const router = createBrowserRouter([
  {
    path: "/",
    element: <MainLayout />,
    children: [
      { index: true, element: withSuspense(<LandingPage />) },
      { path: "products", element: withSuspense(<CatalogPage />) },
      { path: "products/:slug", element: withSuspense(<ProductDetailPage />) },
      { path: "wishlist", element: withSuspense(<WishlistPage />) },
      { path: "checkout", element: withSuspense(<CheckoutPage />) },
      { path: "orders", element: withSuspense(<OrdersPage />) },
      { path: "orders/:orderNumber", element: withSuspense(<OrderDetailPage />) },
      { path: "login", element: withSuspense(<LoginPage />) },
      { path: "register", element: withSuspense(<RegisterPage />) },
      { path: "account", element: withSuspense(<AccountPage />) },
      { path: "*", element: withSuspense(<NotFoundPage />) },
    ],
  },
  {
    path: "/admin",
    element: (
      <RequireAdmin>
        <Suspense fallback={<RouteFallback />}>
          <AdminLayout />
        </Suspense>
      </RequireAdmin>
    ),
    children: [
      { index: true, element: withSuspense(<AdminOverviewPage />) },
      { path: "products", element: withSuspense(<AdminProductsPage />) },
      { path: "categories", element: withSuspense(<AdminCategoriesPage />) },
      { path: "orders", element: withSuspense(<AdminOrdersPage />) },
      { path: "customers", element: withSuspense(<AdminCustomersPage />) },
    ],
  },
]);
