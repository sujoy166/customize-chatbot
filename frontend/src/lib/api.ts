export interface ApiErrorResponse {
  error?: string;
  message?: string;
}

export const AUTH_API_URL = process.env.NEXT_PUBLIC_AUTH_URL || "http://localhost:8081";
export const AGENT_API_URL = process.env.NEXT_PUBLIC_AGENT_URL || "http://localhost:8082";
export const CHAT_API_URL = process.env.NEXT_PUBLIC_CHAT_URL || "http://localhost:8083";

export async function fetchJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init);
  const contentType = response.headers.get("content-type") || "";
  
  // Handle 204 No Content responses
  if (response.status === 204) {
    return {} as T;
  }
  
  const payload: ApiErrorResponse | T | null = contentType.includes("application/json") ? await response.json() : null;

  if (!response.ok) {
    const message = payload && typeof payload === "object" && "error" in payload && payload.error
      ? payload.error
      : "Request failed. The API did not return JSON. Make sure backend services are running.";
    throw new Error(message);
  }

  if (!payload) {
    throw new Error("Invalid API response. Expected JSON payload.");
  }

  return payload as T;
}

export function getAuthToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  return window.localStorage.getItem("token");
}

export function authHeaders(token: string | null): HeadersInit {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) {
    return "Never";
  }
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) {
    return "Never";
  }
  const value = new Date(iso).getTime();
  const deltaSeconds = Math.max(1, Math.round((Date.now() - value) / 1000));
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 60 * 60 * 24 * 365],
    ["month", 60 * 60 * 24 * 30],
    ["day", 60 * 60 * 24],
    ["hour", 60 * 60],
    ["minute", 60],
    ["second", 1],
  ];
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, seconds] of units) {
    if (deltaSeconds >= seconds) {
      return formatter.format(-Math.round(deltaSeconds / seconds), unit);
    }
  }
  return "just now";
}
