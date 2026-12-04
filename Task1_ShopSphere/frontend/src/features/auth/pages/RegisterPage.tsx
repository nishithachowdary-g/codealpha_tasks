import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/features/auth/context/useAuth";
import { ApiError } from "@/lib/apiClient";

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = searchParams.get("next");
  const safeNext = nextPath && nextPath.startsWith("/") ? nextPath : "/account";

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await register({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
      });
      navigate(safeNext);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create account.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-16 sm:px-6">
      <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">Membership</p>
      <h1 className="mt-2 font-serif text-4xl text-ink">Create your account</h1>
      <p className="mt-2 text-sm text-muted">
        Manage saved shipping addresses and review objects in the ShopSphere collection.
      </p>

      <form
        onSubmit={handleSubmit}
        className="mt-8 space-y-4 rounded-sm border border-border bg-surface p-6 sm:p-8"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="reg-first" className="block text-xs font-medium text-ink">
              First Name
            </label>
            <input
              id="reg-first"
              type="text"
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="mt-1.5 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>
          <div>
            <label htmlFor="reg-last" className="block text-xs font-medium text-ink">
              Last Name
            </label>
            <input
              id="reg-last"
              type="text"
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="mt-1.5 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>
        </div>

        <div>
          <label htmlFor="reg-email" className="block text-xs font-medium text-ink">
            Email Address
          </label>
          <input
            id="reg-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1.5 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
          />
        </div>

        <div>
          <label htmlFor="reg-phone" className="block text-xs font-medium text-ink">
            Phone (optional)
          </label>
          <input
            id="reg-phone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="mt-1.5 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
          />
        </div>

        <div>
          <label htmlFor="reg-password" className="block text-xs font-medium text-ink">
            Password (minimum 8 characters)
          </label>
          <input
            id="reg-password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1.5 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
          />
        </div>

        {error && (
          <p role="alert" className="rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/5 px-3 py-2 text-xs text-[#A63A3A]">
            {error}
          </p>
        )}

        <Button type="submit" disabled={submitting} className="w-full" size="lg">
          {submitting ? "Creating account..." : "Create Account"}
        </Button>

        <p className="text-center text-xs text-muted">
          Already have an account?{" "}
          <Link to="/login" className="font-semibold text-forest hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </div>
  );
}
