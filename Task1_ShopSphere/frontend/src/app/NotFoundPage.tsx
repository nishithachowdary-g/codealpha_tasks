import { Link } from "react-router-dom";
import { buttonClasses } from "@/components/ui/buttonStyles";

export function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center justify-center px-4 py-24 text-center">
      <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">404</p>
      <h1 className="mt-3 font-serif text-5xl text-ink">Page not found</h1>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        The object or route you requested is unavailable. Continue exploring the current collection.
      </p>
      <div className="mt-8 flex gap-3">
        <Link to="/" className={buttonClasses({ variant: "outline" })}>
          Back Home
        </Link>
        <Link to="/products" className={buttonClasses()}>
          Browse Collection
        </Link>
      </div>
    </div>
  );
}
