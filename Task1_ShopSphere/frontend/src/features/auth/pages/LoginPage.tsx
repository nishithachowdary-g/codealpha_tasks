import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/features/auth/context/useAuth";
import { ApiError } from "@/lib/apiClient";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = searchParams.get("next");
  const safeNext = nextPath && nextPath.startsWith("/") ? nextPath : "/account";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      navigate(safeNext);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
      <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">Account</p>
      <h1 className="mt-2 font-serif text-4xl text-ink">Sign in to ShopSphere</h1>
      <p className="mt-2 text-sm text-muted">
        Access your saved profile, shipping addresses, and verified review permissions.
      </p>

      <form
        onSubmit={handleSubmit}
        className="mt-8 space-y-5 rounded-sm border border-border bg-surface p-6 sm:p-8"
      >
        <div>
          <label htmlFor="login-email" className="block text-xs font-medium text-ink">
            Email Address
          </label>
          <input
            id="login-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1.5 w-full rounded-sm border border-border bg-canvas px-3.5 py-2.5 text-sm text-ink"
          />
        </div>

        <div>
          <label htmlFor="login-password" className="block text-xs font-medium text-ink">
            Password
          </label>
          <input
            id="login-password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1.5 w-full rounded-sm border border-border bg-canvas px-3.5 py-2.5 text-sm text-ink"
          />
        </div>

        {error && (
          <p role="alert" className="rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/5 px-3 py-2 text-xs text-[#A63A3A]">
            {error}
          </p>
        )}

        <Button type="submit" disabled={submitting} className="w-full" size="lg">
          {submitting ? "Signing in..." : "Sign In"}
        </Button>

        <p className="text-center text-xs text-muted">
          New to ShopSphere?{" "}
          <Link
            to={nextPath ? `/register?next=${encodeURIComponent(safeNext)}` : "/register"}
            className="font-semibold text-forest hover:underline"
          >
            Create an account
          </Link>
        </p>
      </form>
    </div>
  );
}
