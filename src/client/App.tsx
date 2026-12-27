import { useEffect, useState } from "react";
import { ApiError, setUnauthorizedHandler } from "./api";
import { JobsProvider } from "./jobs";
import { decideRoute, type Phase } from "./routeGuard";
import {
  currentRouterState,
  interceptLinkClicks,
  navigate,
  type RouterState,
  subscribe,
} from "./router";
import { fetchMe } from "./session";
import { UploadProvider } from "./uploads";
import { Browser } from "./views/Browser";
import { Login, Mark } from "./views/Login";
import { NotFound } from "./views/NotFound";
import { SetPassword } from "./views/SetPassword";
import { Settings } from "./views/Settings";

type AppPhase = Phase | "loading" | "error";

export function App() {
  const [router, setRouter] = useState<RouterState>(() => currentRouterState());
  const [phase, setPhase] = useState<AppPhase>("loading");
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setRouter(currentRouterState());
    const unsubscribe = subscribe(setRouter);
    const unintercept = interceptLinkClicks((url) => navigate(url));
    return () => {
      unsubscribe();
      unintercept();
    };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setPhase("anonymous");
      const current = currentRouterState();
      const url =
        current.pathname === "/" || current.pathname === "/login"
          ? "/login"
          : `/login?next=${encodeURIComponent(current.pathname + current.search)}`;
      navigate(url, { replace: true });
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    void attempt; // re-run on Retry
    let cancelled = false;
    setPhase("loading");
    setMessage("");

    const checkSession = async () => {
      try {
        const me = await fetchMe();
        if (cancelled) return;
        setPhase(me === null ? "anonymous" : me.mustChangePassword ? "must-change" : "authed");
      } catch (cause) {
        if (cancelled) return;
        setMessage(
          cause instanceof ApiError
            ? cause.message
            : "Couldn't reach the server. Check that it is running, then try again.",
        );
        setPhase("error");
      }
    };

    void checkSession();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const decision =
    phase === "loading" || phase === "error"
      ? null
      : decideRoute(phase, router.pathname, router.search);

  useEffect(() => {
    if (decision?.redirectTo !== undefined) {
      navigate(decision.redirectTo, { replace: true });
    }
  }, [decision?.redirectTo]);

  if (phase === "loading" || (decision !== null && decision.redirectTo !== undefined)) {
    return (
      <main
        className="auth-canvas flex min-h-screen flex-col items-center justify-center gap-4"
        data-route={router.route.name}
        role="status"
        aria-live="polite"
      >
        <div className="spinner h-7 w-7 rounded-pill border-2 border-border border-t-accent" />
        <span className="text-[13px] text-subtle">
          {phase === "loading" ? "Loading…" : "Redirecting…"}
        </span>
      </main>
    );
  }

  if (phase === "error" || decision === null) {
    return (
      <main
        className="auth-canvas flex min-h-screen items-center justify-center px-6 py-12"
        data-route={router.route.name}
      >
        <div className="w-full max-w-[420px] rounded-card border border-border bg-surface p-10 shadow-quiet">
          <div className="flex items-center gap-3">
            <Mark className="h-9 w-9 text-accent" />
            <span className="text-[20px] font-semibold tracking-[-0.02em] text-ink">stored</span>
          </div>
          <p className="mt-8 text-[14px] leading-6 text-subtle">{message}</p>
          <button
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
            className="mt-6 h-10 rounded-control bg-accent px-5 text-[14px] font-medium text-surface transition-colors duration-150 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Retry
          </button>
        </div>
      </main>
    );
  }

  const view = (() => {
    switch (decision.view) {
      case "login":
        return (
          <div data-route={router.route.name}>
            <Login onSuccess={(mustChange) => setPhase(mustChange ? "must-change" : "authed")} />
          </div>
        );
      case "set-password":
        return (
          <div data-route={router.route.name}>
            <SetPassword
              onDone={() => setPhase("authed")}
              onSignedOut={() => setPhase("anonymous")}
            />
          </div>
        );
      case "files":
        return (
          <div data-route={router.route.name}>
            <Browser
              segments={router.route.name === "files" ? router.route.segments : []}
              onSignedOut={() => setPhase("anonymous")}
            />
          </div>
        );
      case "settings":
        return (
          <div data-route={router.route.name}>
            <Settings onSignedOut={() => setPhase("anonymous")} />
          </div>
        );
      case "not-found":
        return (
          <div data-route={router.route.name}>
            <NotFound />
          </div>
        );
    }
  })();

  return decision.view === "files" || decision.view === "settings" ? (
    <JobsProvider>
      <UploadProvider>{view}</UploadProvider>
    </JobsProvider>
  ) : (
    view
  );
}
