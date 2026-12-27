import { ApiError, apiFetch } from "./api";
import { validateNext } from "./routeGuard";

export interface MeResponse {
  mustChangePassword: boolean;
}

export function fetchMe(): Promise<MeResponse | null> {
  return apiFetch<MeResponse>("/api/auth/me", { skipUnauthorizedHandler: true }).catch(
    (error: unknown) => {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    },
  );
}

export function login(password: string): Promise<MeResponse> {
  return apiFetch<MeResponse>("/api/auth/login", {
    method: "POST",
    body: { password },
    skipUnauthorizedHandler: true,
  });
}

export function logout(): Promise<void> {
  return apiFetch<void>("/api/auth/logout", { method: "POST" });
}

export function changePassword(body: {
  currentPassword?: string;
  newPassword: string;
}): Promise<void> {
  return apiFetch<void>("/api/auth/change-password", { method: "POST", body });
}

/** Safe post-login redirect target from a query string, or undefined. */
export function nextFromSearch(search: string): string | undefined {
  return validateNext(new URLSearchParams(search).get("next"));
}
