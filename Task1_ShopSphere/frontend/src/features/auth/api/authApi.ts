import { apiRequest } from "@/lib/apiClient";
import type { Address, User } from "@/types/api";

export interface AuthResponse {
  user: User;
  access: string;
}

export interface RegisterPayload {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
  phone?: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export function registerUser(payload: RegisterPayload): Promise<AuthResponse> {
  return apiRequest<AuthResponse>("/auth/register/", {
    method: "POST",
    body: payload,
    skipAuthRefresh: true,
  });
}

export function loginUser(payload: LoginPayload): Promise<AuthResponse> {
  return apiRequest<AuthResponse>("/auth/login/", {
    method: "POST",
    body: payload,
    skipAuthRefresh: true,
  });
}

export function logoutUser(): Promise<{ detail: string }> {
  return apiRequest<{ detail: string }>("/auth/logout/", {
    method: "POST",
    skipAuthRefresh: true,
  });
}

export function fetchCurrentUser(): Promise<User> {
  return apiRequest<User>("/auth/me/");
}

export function updateProfile(payload: {
  first_name?: string;
  last_name?: string;
  phone?: string;
}): Promise<User> {
  return apiRequest<User>("/auth/me/", {
    method: "PATCH",
    body: payload,
  });
}

export function fetchAddresses(): Promise<Address[]> {
  return apiRequest<Address[]>("/auth/addresses/");
}

export function createAddress(payload: {
  label: string;
  full_name: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  is_default?: boolean;
}): Promise<Address> {
  return apiRequest<Address>("/auth/addresses/", {
    method: "POST",
    body: payload,
  });
}

export function deleteAddress(id: string): Promise<void> {
  return apiRequest<void>(`/auth/addresses/${encodeURIComponent(id)}/`, {
    method: "DELETE",
  });
}
