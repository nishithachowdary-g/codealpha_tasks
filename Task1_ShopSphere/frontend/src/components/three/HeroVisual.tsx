import { Box, Image as ImageIcon } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { lazy, Suspense, useState } from "react";
import { WebGLErrorBoundary } from "@/components/three/WebGLErrorBoundary";
import { resolveMediaUrl } from "@/lib/formatters";

const LazyHeroArtifact3D = lazy(() => import("@/components/three/HeroArtifact3D"));

interface HeroVisualProps {
  fallbackImageUrl?: string | null;
  caption?: string;
}

function HeroStaticFallback({
  fallbackImageUrl,
  caption,
}: {
  fallbackImageUrl?: string | null;
  caption: string;
}) {
  const resolved = resolveMediaUrl(fallbackImageUrl);

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-stone">
      {resolved ? (
        <img
          src={resolved}
          alt={caption}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex flex-col items-center justify-center px-8 text-center">
          <div className="h-28 w-28 rounded-full border border-bronze/30 bg-bronze-soft/80 shadow-inner" />
          <p className="mt-5 font-serif text-2xl text-ink">{caption}</p>
          <p className="mt-1 text-xs tracking-[0.16em] uppercase text-muted">
            Edition 01 — Anodized Aluminum &amp; Brass
          </p>
        </div>
      )}
    </div>
  );
}

export function HeroVisual({
  fallbackImageUrl,
  caption = "Solis Anodized Desk Lamp",
}: HeroVisualProps) {
  const prefersReducedMotion = useReducedMotion();
  const [mode, setMode] = useState<"3d" | "photo">(() =>
    prefersReducedMotion ? "photo" : "3d",
  );

  const staticFallback = (
    <HeroStaticFallback fallbackImageUrl={fallbackImageUrl} caption={caption} />
  );

  return (
    <div className="relative aspect-[4/5] w-full min-w-0 max-w-full overflow-hidden rounded-sm border border-border bg-stone sm:aspect-[5/5] lg:aspect-[4/4.4]">
      {mode === "3d" ? (
        <WebGLErrorBoundary fallback={staticFallback}>
          <Suspense fallback={staticFallback}>
            <LazyHeroArtifact3D />
          </Suspense>
        </WebGLErrorBoundary>
      ) : (
        staticFallback
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 bg-gradient-to-t from-ink/20 via-transparent to-transparent px-4 py-3">
        <span className="rounded-sm border border-border/80 bg-canvas/90 px-2.5 py-1 text-[11px] font-medium tracking-wide text-ink">
          {mode === "3d" ? "Interactive 3D Study — Drag to Orbit" : caption}
        </span>

        <button
          type="button"
          onClick={() => setMode((prev) => (prev === "3d" ? "photo" : "3d"))}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-sm border border-border bg-canvas/95 px-2.5 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-surface cursor-pointer"
        >
          {mode === "3d" ? (
            <>
              <ImageIcon className="h-3.5 w-3.5 text-bronze" />
              Studio Still
            </>
          ) : (
            <>
              <Box className="h-3.5 w-3.5 text-forest" />
              View 3D Study
            </>
          )}
        </button>
      </div>
    </div>
  );
}
