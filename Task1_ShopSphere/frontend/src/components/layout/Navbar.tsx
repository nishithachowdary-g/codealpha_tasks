import { Heart, Menu, Package, Search, ShoppingBag, User, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "@/features/auth/context/useAuth";
import { useBag } from "@/features/bag/context/useBag";
import { useWishlist } from "@/features/wishlist/context/useWishlist";

const NAV_LINKS = [
  { label: "All Objects", to: "/products" },
  { label: "Lighting", to: "/products?category=lighting" },
  { label: "Audio", to: "/products?category=audio" },
  { label: "Workspace", to: "/products?category=workspace" },
  { label: "Carry & Travel", to: "/products?category=carry-travel" },
];

export function Navbar() {
  const { user } = useAuth();
  const { totalCount, openBag } = useBag();
  const { items: wishlistItems } = useWishlist();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSearchOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = searchQuery.trim();
    setSearchOpen(false);
    setMobileMenuOpen(false);
    if (trimmed) {
      navigate(`/products?search=${encodeURIComponent(trimmed)}`);
    } else {
      navigate("/products");
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-canvas/95 backdrop-blur-xs">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileMenuOpen}
            onClick={() => {
              setSearchOpen(false);
              setMobileMenuOpen((prev) => !prev);
            }}
            className="inline-flex h-10 w-10 items-center justify-center rounded-sm text-ink hover:bg-stone lg:hidden cursor-pointer"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          <Link
            to="/"
            className="font-serif text-2xl tracking-tight text-ink sm:text-[1.75rem]"
          >
            ShopSphere
          </Link>
        </div>

        <nav aria-label="Primary collection navigation" className="hidden items-center gap-7 lg:flex">
          {NAV_LINKS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className="text-xs font-medium tracking-[0.12em] uppercase text-muted transition-colors hover:text-ink"
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="flex items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            aria-label="Search catalog"
            aria-expanded={searchOpen}
            onClick={() => {
              setMobileMenuOpen(false);
              setSearchOpen((prev) => !prev);
            }}
            className="inline-flex h-10 w-10 items-center justify-center rounded-sm text-ink transition-colors hover:bg-stone cursor-pointer"
          >
            <Search className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>

          <Link
            to="/wishlist"
            aria-label={`Saved wishlist (${wishlistItems.length} items)`}
            className="relative inline-flex h-10 items-center gap-1.5 rounded-sm px-2 text-xs font-medium text-ink transition-colors hover:bg-stone"
          >
            <Heart className="h-[18px] w-[18px]" strokeWidth={1.75} />
            {user && wishlistItems.length > 0 && (
              <span className="tabular-nums text-[11px] text-bronze">
                {wishlistItems.length}
              </span>
            )}
          </Link>

          {user && (
            <Link
              to="/orders"
              aria-label="Order history"
              className="hidden h-10 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium tracking-wide text-ink transition-colors hover:bg-stone sm:inline-flex"
            >
              <Package className="h-[18px] w-[18px]" strokeWidth={1.75} />
              <span className="hidden md:inline">Orders</span>
            </Link>
          )}

          {user?.role === "ADMIN" && (
            <Link
              to="/admin"
              className="hidden h-8 items-center rounded-sm bg-forest px-2.5 text-[11px] font-semibold tracking-wide uppercase text-canvas hover:bg-forest-hover sm:inline-flex"
            >
              Admin
            </Link>
          )}

          <Link
            to={user ? "/account" : "/login"}
            aria-label={user ? "Account profile" : "Sign in"}
            className="inline-flex h-10 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium tracking-wide text-ink transition-colors hover:bg-stone"
          >
            <User className="h-[18px] w-[18px]" strokeWidth={1.75} />
            <span className="hidden sm:inline">{user ? user.first_name : "Account"}</span>
          </Link>

          <button
            type="button"
            aria-label={`Open shopping bag (${totalCount} items)`}
            onClick={openBag}
            className="relative inline-flex h-10 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium tracking-wide text-ink transition-colors hover:bg-stone cursor-pointer"
          >
            <ShoppingBag className="h-[18px] w-[18px]" strokeWidth={1.75} />
            <span className="tabular-nums">{totalCount}</span>
          </button>
        </div>
      </div>

      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden border-t border-border bg-surface"
          >
            <form
              onSubmit={handleSearchSubmit}
              className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-6 lg:px-8"
            >
              <Search className="h-4 w-4 shrink-0 text-muted" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search architectural lamps, planar headphones, CNC keyboards..."
                className="w-full bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-sm bg-forest px-4 py-1.5 text-xs font-medium tracking-wide text-canvas hover:bg-forest-hover cursor-pointer"
              >
                Search
              </button>
              <button
                type="button"
                aria-label="Close search"
                onClick={() => setSearchOpen(false)}
                className="p-1.5 text-muted hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.nav
            aria-label="Mobile navigation"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-4rem)] overflow-y-auto overflow-x-hidden border-b border-border bg-canvas shadow-lg lg:hidden"
          >
            <div className="flex flex-col space-y-1 px-4 py-4">
              {NAV_LINKS.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-sm px-3 py-2.5 text-sm font-medium text-ink hover:bg-stone"
                >
                  {item.label}
                </Link>
              ))}
              <Link
                to="/wishlist"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-sm px-3 py-2.5 text-sm font-medium text-ink hover:bg-stone"
              >
                Saved Wishlist
              </Link>
              {user && (
                <Link
                  to="/orders"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-sm px-3 py-2.5 text-sm font-medium text-ink hover:bg-stone"
                >
                  Order History
                </Link>
              )}
              {user?.role === "ADMIN" && (
                <Link
                  to="/admin"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-sm px-3 py-2.5 text-sm font-semibold text-bronze hover:bg-stone"
                >
                  Studio Admin
                </Link>
              )}
              <Link
                to={user ? "/account" : "/login"}
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-sm px-3 py-2.5 text-sm font-medium text-forest hover:bg-stone"
              >
                {user ? `Account (${user.full_name})` : "Sign in / Register"}
              </Link>
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
