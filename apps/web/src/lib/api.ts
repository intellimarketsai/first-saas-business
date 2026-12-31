import { getSupabaseClient } from "./supabase";

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || (process.env.NODE_ENV === "development" ? "http://localhost:4000" : "")).replace(/\/$/, "");

type ApiOptions = Omit<RequestInit, "headers" | "body"> & {
  headers?: HeadersInit;
  body?: unknown;
  businessId?: string | null;
  storeId?: string | null;
};

export async function apiRequest<T>(path: string, options: ApiOptions = {}): Promise<T> {
  if (!API_BASE_URL) throw new Error("Kinbu API endpoint is not configured for this deployment. Please contact info.tradiantq@gmail.com.");
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured. Add the public Supabase URL and anon key.");
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(error.message);
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Your session has expired. Please sign in again.");

  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);
  if (options.businessId) headers.set("x-business-id", options.businessId);
  if (options.storeId) headers.set("x-store-id", options.storeId);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: "no-store"
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof payload?.error === "string" ? payload.error : `Request failed (${response.status}).`;
    throw new Error(message);
  }
  return payload as T;
}
