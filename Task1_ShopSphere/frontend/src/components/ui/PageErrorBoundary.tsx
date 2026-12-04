import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class PageErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Unhandled UI error:", error, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-6 text-center">
          <p className="text-xs font-medium tracking-[0.2em] uppercase text-bronze">
            Unexpected State
          </p>
          <h1 className="mt-3 font-serif text-4xl text-ink">Something went wrong</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            We encountered an unexpected rendering issue. Reload the page to restore your session.
          </p>
          <Button className="mt-6" onClick={() => window.location.assign("/")}>
            Return to Storefront
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}
