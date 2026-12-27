import { parseAppPath, safeNext } from "../shared/routes";

export type Phase = "anonymous" | "must-change" | "authed";
export type View = "login" | "set-password" | "files" | "settings" | "not-found";

export interface RouteDecision {
  view: View;
  redirectTo?: string;
  next?: string;
}

function queryNext(search: string): string | null {
  return new URLSearchParams(search).get("next");
}

/** Only internal single-slash paths that are not auth screens may be used as a post-login target. */
export function validateNext(raw: string | null): string | undefined {
  if (raw === null || safeNext(raw) !== raw) return undefined;
  const route = parseAppPath(raw.split("?", 1)[0] ?? "");
  if (route.name === "login" || route.name === "set-password") return undefined;
  return raw;
}

function withNext(view: View, next: string | undefined): RouteDecision {
  return next === undefined ? { view } : { view, next };
}

function nextRedirectUrl(base: string, next: string | undefined): string {
  return next === undefined ? base : `${base}?next=${encodeURIComponent(next)}`;
}

/** Pure route decision for the auth phase + current URL. No DOM, no side effects. */
export function decideRoute(phase: Phase, pathname: string, search: string): RouteDecision {
  if (phase === "anonymous") {
    if (pathname === "/login") {
      return withNext("login", validateNext(queryNext(search)));
    }
    return {
      view: "login",
      redirectTo:
        pathname === "/" ? "/login" : `/login?next=${encodeURIComponent(pathname + search)}`,
    };
  }

  if (phase === "must-change") {
    if (pathname === "/set-password") {
      return withNext("set-password", validateNext(queryNext(search)));
    }
    if (pathname === "/login") {
      return {
        view: "set-password",
        redirectTo: nextRedirectUrl("/set-password", validateNext(queryNext(search))),
      };
    }
    return {
      view: "set-password",
      redirectTo:
        pathname === "/"
          ? "/set-password"
          : nextRedirectUrl("/set-password", safeNext(pathname + search)),
    };
  }

  if (pathname === "/login" || pathname === "/set-password") {
    return {
      view: "files",
      redirectTo: validateNext(queryNext(search)) ?? "/files",
    };
  }
  if (pathname === "/") {
    return { view: "files", redirectTo: "/files" };
  }

  return { view: parseAppPath(pathname).name };
}
