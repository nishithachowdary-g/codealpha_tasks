import { useGSAP } from "@gsap/react";
import { useQuery } from "@tanstack/react-query";
import gsap from "gsap";
import { ArrowRight, Compass, Layers, ShieldCheck } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useRef } from "react";
import { Link } from "react-router-dom";
import { HeroVisual } from "@/components/three/HeroVisual";
import { buttonClasses } from "@/components/ui/buttonStyles";
import { ErrorFallback } from "@/components/ui/ErrorFallback";
import { ProductCardSkeleton, Skeleton } from "@/components/ui/Skeleton";
import { fetchCategories, fetchProducts } from "@/features/catalog/api/catalogApi";
import { ProductCard } from "@/features/catalog/components/ProductCard";

gsap.registerPlugin(useGSAP);

export function LandingPage() {
  const heroRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();

  useGSAP(
    () => {
      if (prefersReducedMotion) return;
      gsap.from(".hero-stagger", {
        y: 20,
        opacity: 0,
        duration: 0.7,
        stagger: 0.09,
        ease: "power3.out",
        clearProps: "transform,opacity",
      });
    },
    { scope: heroRef, dependencies: [prefersReducedMotion] },
  );

  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: fetchCategories,
  });

  const featuredQuery = useQuery({
    queryKey: ["products", "featured"],
    queryFn: () => fetchProducts({ is_featured: true, page_size: 4 }),
  });

  const heroFallbackImage =
    featuredQuery.data?.results.find((item) => item.slug === "solis-anodized-desk-lamp")
      ?.primary_image?.image ??
    featuredQuery.data?.results[0]?.primary_image?.image ??
    null;

  return (
    <div>
      {/* Editorial Hero */}
      <section ref={heroRef} className="overflow-x-clip border-b border-border bg-canvas">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-20">
          <div className="min-w-0 lg:col-span-6">
            <p className="hero-stagger text-xs font-semibold tracking-[0.2em] uppercase text-bronze">
              Collection 01 — Architectural Objects
            </p>
            <h1 className="hero-stagger mt-4 font-serif text-5xl leading-[1.04] tracking-tight text-ink sm:text-6xl lg:text-[4.25rem]">
              Quiet instruments for living and work.
            </h1>
            <p className="hero-stagger mt-6 max-w-lg text-base leading-relaxed text-muted">
              ShopSphere curates precision lighting, reference audio, and tactile desk tools crafted
              from anodized aluminum, Italian travertine, and oiled walnut.
            </p>

            <div className="hero-stagger mt-8 flex flex-wrap items-center gap-4">
              <Link to="/products" className={buttonClasses({ size: "lg" })}>
                Explore Collection
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/products?category=lighting"
                className={buttonClasses({ variant: "outline", size: "lg" })}
              >
                Shop Lighting
              </Link>
            </div>

            <div className="hero-stagger mt-10 grid grid-cols-3 gap-4 border-t border-border pt-6 sm:gap-6">
              <div>
                <p className="font-serif text-2xl text-ink tabular-nums">97+ CRI</p>
                <p className="mt-0.5 text-xs text-muted">Studio-grade optics</p>
              </div>
              <div>
                <p className="font-serif text-2xl text-ink">Solid Metal</p>
                <p className="mt-0.5 text-xs text-muted">CNC &amp; cast finishes</p>
              </div>
              <div>
                <p className="font-serif text-2xl text-ink">Live Stock</p>
                <p className="mt-0.5 text-xs text-muted">Verified availability</p>
              </div>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-6">
            <HeroVisual
              fallbackImageUrl={heroFallbackImage}
              caption="Solis Anodized Desk Lamp"
            />
          </div>
        </div>
      </section>

      {/* Featured Categories */}
      <section className="border-b border-border bg-surface">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">
                Departments
              </p>
              <h2 className="mt-2 font-serif text-3xl tracking-tight text-ink sm:text-4xl">
                Curated by Discipline
              </h2>
            </div>
            <Link
              to="/products"
              className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-[0.14em] uppercase text-forest hover:underline"
            >
              View full catalog
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-8">
            {categoriesQuery.isLoading ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <Skeleton key={idx} className="h-36 w-full" />
                ))}
              </div>
            ) : categoriesQuery.isError ? (
              <ErrorFallback
                error={categoriesQuery.error}
                title="Unable to load categories"
                onRetry={() => void categoriesQuery.refetch()}
              />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {categoriesQuery.data?.map((category, idx) => (
                  <Link
                    key={category.id}
                    to={`/products?category=${encodeURIComponent(category.slug)}`}
                    className="group flex flex-col justify-between rounded-sm border border-border bg-canvas p-6 transition-colors duration-200 hover:border-forest hover:bg-stone/50"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium tabular-nums text-bronze">
                        0{idx + 1}
                      </span>
                      <ArrowRight className="h-4 w-4 text-muted transition-transform duration-200 group-hover:translate-x-1 group-hover:text-forest" />
                    </div>
                    <div className="mt-8">
                      <h3 className="font-serif text-2xl text-ink">{category.name}</h3>
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted">
                        {category.description}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Featured Products */}
      <section className="bg-canvas">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">
                Selected Editions
              </p>
              <h2 className="mt-2 font-serif text-3xl tracking-tight text-ink sm:text-4xl">
                Featured Objects
              </h2>
            </div>
            <Link
              to="/products?is_featured=true"
              className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-[0.14em] uppercase text-forest hover:underline"
            >
              Shop featured
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-10">
            {featuredQuery.isLoading ? (
              <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <ProductCardSkeleton key={idx} />
                ))}
              </div>
            ) : featuredQuery.isError ? (
              <ErrorFallback
                error={featuredQuery.error}
                title="Unable to load featured products"
                onRetry={() => void featuredQuery.refetch()}
              />
            ) : (
              <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
                {featuredQuery.data?.results.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Curated Editorial Split */}
      <section className="border-t border-border bg-stone/45">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="grid gap-6 md:grid-cols-2">
            <Link
              to="/products?category=audio"
              className="group flex flex-col justify-between rounded-sm border border-border bg-surface p-8 transition-colors hover:border-ink sm:p-10"
            >
              <div>
                <span className="text-xs font-semibold tracking-[0.18em] uppercase text-bronze">
                  Acoustic Series
                </span>
                <h3 className="mt-3 font-serif text-3xl text-ink">
                  Reference monitors &amp; planar listening
                </h3>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-muted">
                  Neutral studio acoustics housed in oiled American walnut and machined magnesium.
                </p>
              </div>
              <span className="mt-8 inline-flex items-center gap-2 text-xs font-semibold tracking-[0.14em] uppercase text-forest group-hover:underline">
                Explore Audio
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>

            <Link
              to="/products?category=workspace"
              className="group flex flex-col justify-between rounded-sm border border-border bg-forest p-8 text-canvas transition-colors hover:bg-forest-hover sm:p-10"
            >
              <div>
                <span className="text-xs font-semibold tracking-[0.18em] uppercase text-canvas/70">
                  Desk Architecture
                </span>
                <h3 className="mt-3 font-serif text-3xl text-canvas">
                  Tactile instruments for focused desks
                </h3>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-canvas/80">
                  Gasket-mounted CNC mechanical keyboards and vegetable-tanned leather catchalls.
                </p>
              </div>
              <span className="mt-8 inline-flex items-center gap-2 text-xs font-semibold tracking-[0.14em] uppercase text-canvas group-hover:underline">
                Explore Workspace
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
          </div>

          {/* Design Pillars */}
          <div className="mt-12 grid gap-8 border-t border-border pt-12 sm:grid-cols-3">
            <div className="flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-border bg-surface text-forest">
                <Compass className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-ink">Intentional Geometry</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Every proportion is resolved for balance, serviceability, and quiet visual calm.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-border bg-surface text-forest">
                <Layers className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-ink">Honest Materials</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Unpainted anodized alloys, travertine stone, and full-grain leather that age cleanly.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-border bg-surface text-forest">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-ink">Live Inventory Integrity</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Real-time SKU stock levels and verified product reviews backed by PostgreSQL.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
