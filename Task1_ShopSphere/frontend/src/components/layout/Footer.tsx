import { Link } from "react-router-dom";

export function Footer() {
  return (
    <footer className="border-t border-border bg-stone/50">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-5">
            <Link to="/" className="font-serif text-3xl tracking-tight text-ink">
              ShopSphere
            </Link>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted">
              Architectural lighting, reference acoustics, and tactile workspace instruments
              engineered for enduring daily use.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
            <div>
              <h2 className="text-xs font-semibold tracking-[0.16em] uppercase text-ink">
                Collection
              </h2>
              <ul className="mt-4 space-y-2.5 text-sm text-muted">
                <li>
                  <Link to="/products" className="hover:text-ink">
                    All Objects
                  </Link>
                </li>
                <li>
                  <Link to="/products?category=lighting" className="hover:text-ink">
                    Lighting
                  </Link>
                </li>
                <li>
                  <Link to="/products?category=audio" className="hover:text-ink">
                    Audio
                  </Link>
                </li>
                <li>
                  <Link to="/products?category=workspace" className="hover:text-ink">
                    Workspace
                  </Link>
                </li>
                <li>
                  <Link to="/products?category=carry-travel" className="hover:text-ink">
                    Carry &amp; Travel
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h2 className="text-xs font-semibold tracking-[0.16em] uppercase text-ink">
                Account
              </h2>
              <ul className="mt-4 space-y-2.5 text-sm text-muted">
                <li>
                  <Link to="/login" className="hover:text-ink">
                    Sign In
                  </Link>
                </li>
                <li>
                  <Link to="/register" className="hover:text-ink">
                    Create Account
                  </Link>
                </li>
                <li>
                  <Link to="/account" className="hover:text-ink">
                    Profile &amp; Addresses
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h2 className="text-xs font-semibold tracking-[0.16em] uppercase text-ink">
                Standards
              </h2>
              <ul className="mt-4 space-y-2.5 text-sm text-muted">
                <li>Anodized &amp; Solid Materials</li>
                <li>Verified Stock Tracking</li>
                <li>Accessible by Design</li>
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-border pt-6 text-xs text-muted sm:flex-row sm:items-center">
          <p>&copy; {new Date().getFullYear()} ShopSphere. Curated objects &amp; instruments.</p>
          <p>Phase 2 Storefront &amp; Discovery Experience</p>
        </div>
      </div>
    </footer>
  );
}
