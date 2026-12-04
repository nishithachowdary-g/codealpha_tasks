import { env } from "@/lib/env";
import type { ApiErrorEnvelope } from "@/types/api";

export class ApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown> | undefined;

  constructor(
    message: string,
    status: number,
    code = "API_ERROR",
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

function buildUrl(path: string, query?: Record<string, string | number | boolean | undefined>): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const url = `${env.apiBaseUrl}${normalized}`;
  if (!query) return url;

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "" && value !== false) {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  try {
    const payload = (await response.json()) as ApiErrorEnvelope;
    if (payload?.error) {
      return new ApiError(
        payload.error.message ?? `Request failed (${response.status})`,
        response.status,
        payload.error.code ?? "API_ERROR",
        payload.error.details,
      );
    }
  } catch {
    // Response body is not JSON
  }
  return new ApiError(`Request failed with status ${response.status}`, response.status);
}

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const response = await fetch(`${env.apiBaseUrl}/auth/refresh/`, {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) {
        setAccessToken(null);
        return null;
      }
      const data = (await response.json()) as { access?: string };
      const nextToken = data.access ?? null;
      setAccessToken(nextToken);
      return nextToken;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  skipAuthRefresh?: boolean;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, query, skipAuthRefresh = false, headers: customHeaders, ...rest } = options;

  const executeFetch = async (token: string | null) => {
    const headers = new Headers(customHeaders);
    if (body !== undefined && !(body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    return fetch(buildUrl(path, query), {
      ...rest,
      headers,
      credentials: "include",
      body:
        body === undefined
          ? undefined
          : body instanceof FormData
            ? body
            : JSON.stringify(body),
    });
  };

  let response = await executeFetch(accessToken);

  if (response.status === 401 && !skipAuthRefresh && !path.startsWith("/auth/refresh")) {
    const nextToken = await refreshAccessToken();
    if (nextToken) {
      response = await executeFetch(nextToken);
    }
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
