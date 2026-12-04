import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LogOut, MapPin, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { buttonClasses } from "@/components/ui/buttonStyles";
import { ErrorFallback } from "@/components/ui/ErrorFallback";
import {
  createAddress,
  deleteAddress,
  fetchAddresses,
  updateProfile,
} from "@/features/auth/api/authApi";
import { useAuth } from "@/features/auth/context/useAuth";
import { ApiError } from "@/lib/apiClient";

export function AccountPage() {
  const { user, isInitializing, logout, refreshUser } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [draftFirstName, setDraftFirstName] = useState<string | null>(null);
  const [draftLastName, setDraftLastName] = useState<string | null>(null);
  const [draftPhone, setDraftPhone] = useState<string | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  const [addrLabel, setAddrLabel] = useState("Home");
  const [addrLine1, setAddrLine1] = useState("");
  const [addrCity, setAddrCity] = useState("");
  const [addrState, setAddrState] = useState("");
  const [addrPostal, setAddrPostal] = useState("");
  const [addrCountry, setAddrCountry] = useState("US");
  const [addrError, setAddrError] = useState<string | null>(null);

  const firstName = draftFirstName ?? user?.first_name ?? "";
  const lastName = draftLastName ?? user?.last_name ?? "";
  const phone = draftPhone ?? user?.phone ?? "";

  const addressesQuery = useQuery({
    queryKey: ["auth", "addresses"],
    queryFn: fetchAddresses,
    enabled: Boolean(user),
  });

  const profileMutation = useMutation({
    mutationFn: updateProfile,
    onSuccess: async () => {
      await refreshUser();
      setProfileNotice("Profile updated.");
    },
  });

  const createAddrMutation = useMutation({
    mutationFn: createAddress,
    onSuccess: async () => {
      setAddrLine1("");
      setAddrCity("");
      setAddrState("");
      setAddrPostal("");
      setAddrError(null);
      await queryClient.invalidateQueries({ queryKey: ["auth", "addresses"] });
    },
    onError: (err) => {
      setAddrError(err instanceof ApiError ? err.message : "Could not save address.");
    },
  });

  const deleteAddrMutation = useMutation({
    mutationFn: deleteAddress,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["auth", "addresses"] });
    },
  });

  if (isInitializing) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-sm text-muted">
        Restoring session...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <h1 className="font-serif text-4xl text-ink">Sign in required</h1>
        <p className="mt-3 text-sm text-muted">
          Please sign in to view your profile and saved addresses.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link to="/login" className={buttonClasses()}>
            Sign In
          </Link>
          <Link to="/register" className={buttonClasses({ variant: "outline" })}>
            Create Account
          </Link>
        </div>
      </div>
    );
  }

  const handleProfileSave = (event: FormEvent) => {
    event.preventDefault();
    setProfileNotice(null);
    profileMutation.mutate({
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      phone: phone.trim(),
    });
  };

  const handleAddressAdd = (event: FormEvent) => {
    event.preventDefault();
    setAddrError(null);
    createAddrMutation.mutate({
      label: addrLabel.trim() || "Home",
      full_name: user.full_name,
      phone: user.phone || "555-0100",
      line1: addrLine1.trim(),
      city: addrCity.trim(),
      state: addrState.trim(),
      postal_code: addrPostal.trim(),
      country: addrCountry.trim().toUpperCase(),
      is_default: (addressesQuery.data?.length ?? 0) === 0,
    });
  };

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">Account</p>
          <h1 className="mt-1 font-serif text-4xl text-ink">{user.full_name}</h1>
          <p className="mt-1 text-sm text-muted">{user.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {user.role === "ADMIN" && (
            <Link to="/admin" className={buttonClasses({ size: "sm" })}>
              Studio Admin
            </Link>
          )}
          <Link to="/orders" className={buttonClasses({ variant: "outline", size: "sm" })}>
            Order History
          </Link>
          <Link to="/wishlist" className={buttonClasses({ variant: "outline", size: "sm" })}>
            Wishlist
          </Link>
          <Button variant="outline" size="sm" onClick={() => void handleLogout()}>
            <LogOut className="h-4 w-4" />
            Sign Out
          </Button>
        </div>
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-12">
        {/* Profile Form */}
        <form
          onSubmit={handleProfileSave}
          className="space-y-4 rounded-sm border border-border bg-surface p-6 lg:col-span-5"
        >
          <h2 className="font-serif text-2xl text-ink">Profile Details</h2>

          <div>
            <label htmlFor="acc-first" className="block text-xs font-medium text-muted">
              First Name
            </label>
            <input
              id="acc-first"
              type="text"
              required
              value={firstName}
              onChange={(e) => setDraftFirstName(e.target.value)}
              className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>

          <div>
            <label htmlFor="acc-last" className="block text-xs font-medium text-muted">
              Last Name
            </label>
            <input
              id="acc-last"
              type="text"
              required
              value={lastName}
              onChange={(e) => setDraftLastName(e.target.value)}
              className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>

          <div>
            <label htmlFor="acc-phone" className="block text-xs font-medium text-muted">
              Phone
            </label>
            <input
              id="acc-phone"
              type="tel"
              value={phone}
              onChange={(e) => setDraftPhone(e.target.value)}
              className="mt-1 w-full rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>

          {profileNotice && <p className="text-xs text-[#1E6B47]">{profileNotice}</p>}

          <Button type="submit" size="sm" disabled={profileMutation.isPending}>
            {profileMutation.isPending ? "Saving..." : "Save Profile"}
          </Button>
        </form>

        {/* Addresses */}
        <div className="space-y-6 lg:col-span-7">
          <div className="rounded-sm border border-border bg-surface p-6">
            <h2 className="font-serif text-2xl text-ink">Saved Addresses</h2>

            {addressesQuery.isError ? (
              <div className="mt-4">
                <ErrorFallback
                  error={addressesQuery.error}
                  onRetry={() => void addressesQuery.refetch()}
                />
              </div>
            ) : (
              <ul className="mt-4 space-y-3">
                {addressesQuery.data?.length === 0 && (
                  <li className="text-sm text-muted">No saved addresses yet.</li>
                )}
                {addressesQuery.data?.map((addr) => (
                  <li
                    key={addr.id}
                    className="flex items-start justify-between gap-4 rounded-sm border border-border bg-canvas p-4"
                  >
                    <div className="flex items-start gap-3">
                      <MapPin className="mt-0.5 h-4 w-4 text-bronze" />
                      <div className="text-sm">
                        <p className="font-medium text-ink">
                          {addr.label}{" "}
                          {addr.is_default && (
                            <span className="ml-1.5 rounded-sm bg-forest/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-forest">
                              Default
                            </span>
                          )}
                        </p>
                        <p className="text-muted">
                          {addr.line1}, {addr.city}, {addr.state} {addr.postal_code} ({addr.country})
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete address ${addr.label}`}
                      onClick={() => deleteAddrMutation.mutate(addr.id)}
                      className="p-1 text-muted hover:text-[#A63A3A] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <form onSubmit={handleAddressAdd} className="mt-6 space-y-3 border-t border-border pt-5">
              <h3 className="text-xs font-semibold tracking-[0.14em] uppercase text-ink">
                Add Shipping Address
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  placeholder="Label (e.g. Studio)"
                  value={addrLabel}
                  onChange={(e) => setAddrLabel(e.target.value)}
                  className="rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                />
                <input
                  type="text"
                  required
                  placeholder="Street address"
                  value={addrLine1}
                  onChange={(e) => setAddrLine1(e.target.value)}
                  className="rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                />
                <input
                  type="text"
                  required
                  placeholder="City"
                  value={addrCity}
                  onChange={(e) => setAddrCity(e.target.value)}
                  className="rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                />
                <input
                  type="text"
                  required
                  placeholder="State / Region"
                  value={addrState}
                  onChange={(e) => setAddrState(e.target.value)}
                  className="rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                />
                <input
                  type="text"
                  required
                  placeholder="Postal code"
                  value={addrPostal}
                  onChange={(e) => setAddrPostal(e.target.value)}
                  className="rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink"
                />
                <input
                  type="text"
                  required
                  maxLength={2}
                  placeholder="Country (2-letter, e.g. US)"
                  value={addrCountry}
                  onChange={(e) => setAddrCountry(e.target.value)}
                  className="rounded-sm border border-border bg-canvas px-3 py-2 text-sm text-ink uppercase"
                />
              </div>

              {addrError && <p className="text-xs text-[#A63A3A]">{addrError}</p>}

              <Button type="submit" variant="outline" size="sm" disabled={createAddrMutation.isPending}>
                {createAddrMutation.isPending ? "Adding..." : "Add Address"}
              </Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
