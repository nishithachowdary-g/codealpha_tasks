import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ApiError } from "@/lib/apiClient";

interface ErrorFallbackProps {
  error: unknown;
  title?: string;
  onRetry?: () => void;
}

export function ErrorFallback({
  error,
  title = "Unable to load this section",
  onRetry,
}: ErrorFallbackProps) {
  const message =
    error instanceof ApiError
      ? error.message
      : error instanceof Error
        ? error.message
        : "The backend service could not be reached. Please check that the API server is running.";

  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-sm border border-[#A63A3A]/25 bg-[#A63A3A]/[0.03] px-6 py-14 text-center"
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[#A63A3A]/10 text-[#A63A3A]">
        <AlertCircle className="h-5 w-5" />
      </div>
      <h3 className="font-serif text-2xl text-ink">{title}</h3>
      <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">{message}</p>
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-6" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Try again
        </Button>
      )}
    </div>
  );
}
