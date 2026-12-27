import { Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ApiError } from "../api";
import { login } from "../session";

export function Mark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="currentColor" />
      <path
        d="M16 25a4 4 0 0 1 4-4h8.5l4 4.5H44a4 4 0 0 1 4 4V43a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V25Z"
        fill="#FFFFFF"
      />
      <path d="M16 32h32" stroke="#EEF0FF" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Login({ onSuccess }: { onSuccess: (mustChangePassword: boolean) => void }) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending || password === "") return;
    setPending(true);
    setError(null);
    try {
      const result = await login(password);
      onSuccess(result.mustChangePassword);
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 401
          ? "Incorrect password."
          : cause instanceof Error
            ? cause.message
            : "Couldn't sign in. Try again.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="auth-canvas flex min-h-screen items-center justify-center px-6 py-12">
      <div className="w-full max-w-[420px] rounded-card border border-border bg-surface p-10 shadow-quiet">
        <div className="flex items-center gap-3">
          <Mark className="h-9 w-9 text-accent" />
          <span className="text-[20px] font-semibold tracking-[-0.02em] text-ink">stored</span>
        </div>

        <h1 className="mt-9 text-[20px] font-semibold tracking-[-0.01em] text-ink">Sign in</h1>
        <p className="mt-2 text-[14px] leading-6 text-subtle">
          Enter your admin password to open your files.
        </p>

        <form className="mt-7" onSubmit={(event) => void onSubmit(event)} aria-busy={pending}>
          <label htmlFor="admin-password" className="block text-[14px] font-medium text-ink">
            Admin password
          </label>
          <div className="relative mt-2">
            <Lock
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-subtle"
              strokeWidth={1.75}
            />
            <input
              ref={inputRef}
              id="admin-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={pending}
              aria-invalid={error !== null}
              aria-describedby={error !== null ? "login-error" : undefined}
              placeholder="••••••••••••"
              className={`h-11 w-full rounded-control border bg-surface pl-11 pr-11 text-[14px] text-ink placeholder:text-subtle/70 transition-colors duration-150 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                error !== null
                  ? "border-danger focus:border-danger"
                  : "border-border hover:border-subtle/50 focus:border-accent"
              }`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-control p-2 text-subtle transition-colors duration-150 hover:bg-muted hover:text-ink"
            >
              {showPassword ? (
                <EyeOff aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.75} />
              ) : (
                <Eye aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.75} />
              )}
            </button>
          </div>

          {error !== null && (
            <p id="login-error" role="alert" className="mt-3 text-[13px] leading-5 text-danger">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={pending || password === ""}
            aria-busy={pending}
            className={`mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-control bg-accent text-[14px] font-medium text-surface transition-opacity duration-150 ${
              pending || password === "" ? "cursor-not-allowed opacity-55" : "hover:opacity-90"
            }`}
          >
            {pending && (
              <Loader2 aria-hidden="true" className="spinner h-4 w-4" strokeWidth={1.75} />
            )}
            {pending ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </main>
  );
}
