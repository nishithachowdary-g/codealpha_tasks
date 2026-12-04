import { ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { buttonClasses } from "@/components/ui/buttonStyles";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/features/auth/context/useAuth";

export function RequireAdmin({ children }: { children: ReactNode }) {
  const { user, isInitializing } = useAuth();
  const location = useLocation();

  if (isInitializing) {
    return (
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-12 sm:px-6">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  if (user.role !== "ADMIN") {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center justify-center px-4 py-24 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#A63A3A]/10 text-[#A63A3A]">
          <ShieldAlert className="h-5 w-5" />
        </div>
        <p className="text-xs font-semibold tracking-[0.2em] uppercase text-[#A63A3A]">
          403 Forbidden
        </p>
        <h1 className="mt-2 font-serif text-4xl text-ink">Admin access required</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Your account ({user.email}) does not have administrative permissions for ShopSphere Studio.
        </p>
        <Link to="/" className={`mt-6 ${buttonClasses({ variant: "outline" })}`}>
          Return to Storefront
        </Link>
      </div>
    );
  }

  return <>{children}</>;
}
