import { env } from "@/lib/env";

const usdFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
});

export function formatPrice(value: string | number): string {
  const numeric = typeof value === "string" ? Number.parseFloat(value) : value;
  if (Number.isNaN(numeric)) {
    return "$0.00";
  }
  return usdFormatter.format(numeric);
}

export function formatShortDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:")) {
    return url;
  }
  // If VITE_API_BASE_URL points to a different origin (e.g. http://127.0.0.1:8000/api/v1),
  // resolve relative /media/... URLs against that origin.
  if (env.apiBaseUrl.startsWith("http")) {
    try {
      const origin = new URL(env.apiBaseUrl).origin;
      return `${origin}${url.startsWith("/") ? url : `/${url}`}`;
    } catch {
      return url;
    }
  }
  return url.startsWith("/") ? url : `/${url}`;
}
