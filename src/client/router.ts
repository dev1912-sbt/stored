import { type AppRoute, parseAppPath } from "../shared/routes";

export interface RouterState {
  pathname: string;
  search: string;
  route: AppRoute;
}

export function currentRouterState(): RouterState {
  return {
    pathname: window.location.pathname,
    search: window.location.search,
    route: parseAppPath(window.location.pathname),
  };
}

export function historyState(): unknown {
  return window.history.state;
}

export function navigate(url: string, options: { replace?: boolean; state?: unknown } = {}): void {
  const state = options.state ?? null;
  if (options.replace) {
    window.history.replaceState(state, "", url);
  } else {
    window.history.pushState(state, "", url);
  }
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function subscribe(listener: (state: RouterState) => void): () => void {
  const onPopState = () => listener(currentRouterState());
  window.addEventListener("popstate", onPopState);
  return () => window.removeEventListener("popstate", onPopState);
}

/** Intercept plain left-clicks on same-origin <a href>; leave modified/middle/external clicks alone. */
export function interceptLinkClicks(onNavigate: (url: string) => void): () => void {
  const onClick = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest("a[href]");
    if (!(anchor instanceof HTMLAnchorElement)) return;
    if ((anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return;
    const url = new URL(anchor.href, window.location.href);
    if (url.origin !== window.location.origin) return;
    event.preventDefault();
    onNavigate(url.pathname + url.search);
  };
  document.addEventListener("click", onClick);
  return () => document.removeEventListener("click", onClick);
}
