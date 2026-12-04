import {
  ArrowLeft,
  FolderTree,
  LayoutDashboard,
  Menu,
  Package,
  ShoppingBag,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { useAuth } from "@/features/auth/context/useAuth";

const ADMIN_LINKS = [
  { to: "/admin", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/admin/products", label: "Products & Stock", icon: Package, end: false },
  { to: "/admin/categories", label: "Categories", icon: FolderTree, end: false },
  { to: "/admin/orders", label: "Orders", icon: ShoppingBag, end: false },
  { to: "/admin/customers", label: "Customers", icon: Users, end: false },
];

export function AdminLayout() {
  const { user } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label={mobileNavOpen ? "Close admin navigation" : "Open admin navigation"}
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((prev) => !prev)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-sm text-ink hover:bg-stone lg:hidden cursor-pointer"
            >
              {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <Link to="/admin" className="flex items-baseline gap-2.5">
              <span className="font-serif text-2xl tracking-tight text-ink">ShopSphere</span>
              <span className="rounded-sm bg-forest px-2 py-0.5 text-[10px] font-semibold tracking-[0.14em] uppercase text-canvas">
                Studio Admin
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-4">
            <span className="hidden text-xs text-muted sm:inline">{user?.email}</span>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-sm border border-border px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-stone/50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Storefront
            </Link>
          </div>
        </div>

        {mobileNavOpen && (
          <nav aria-label="Mobile admin navigation" className="border-t border-border bg-canvas px-4 py-3 lg:hidden">
            <div className="flex flex-col space-y-1">
              {ADMIN_LINKS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setMobileNavOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 rounded-sm px-3 py-2 text-sm font-medium ${
                        isActive ? "bg-forest text-canvas" : "text-muted hover:bg-stone hover:text-ink"
                      }`
                    }
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </NavLink>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-12 lg:px-8">
        <aside className="hidden lg:col-span-3 lg:block">
          <nav aria-label="Admin navigation" className="sticky top-24 space-y-1">
            {ADMIN_LINKS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-sm px-3.5 py-2.5 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-forest text-canvas"
                        : "text-muted hover:bg-stone hover:text-ink"
                    }`
                  }
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </NavLink>
              );
            })}
          </nav>
        </aside>

        <main className="min-w-0 lg:col-span-9">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
