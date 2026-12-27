import { Loader2 } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ApiError } from "../api";
import { changePassword, logout } from "../session";
import { Mark } from "./Login";

const MIN_LENGTH = 12;
const MAX_LENGTH = 1024;

function inputClass(invalid: boolean): string {
  return `h-11 w-full rounded-control border bg-surface px-4 text-[14px] text-ink transition-colors duration-150 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
    invalid
      ? "border-danger focus:border-danger"
      : "border-border hover:border-subtle/50 focus:border-accent"
  }`;
}

export function SetPassword({
  onDone,
  onSignedOut,
}: {
  onDone: () => void;
  onSignedOut: () => void;
}) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [invalidField, setInvalidField] = useState<"new" | "confirm" | null>(null);
  const [pending, setPending] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const newRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    newRef.current?.focus();
  }, []);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending || signingOut) return;
    setError(null);

    if (newPassword.length < MIN_LENGTH) {
      setInvalidField("new");
      setError("Choose a password of at least 12 characters.");
      return;
    }
    if (newPassword.length > MAX_LENGTH) {
      setInvalidField("new");
      setError("Choose a password of at most 1024 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setInvalidField("confirm");
      setError("The passwords don't match.");
      return;
    }

    setInvalidField(null);
    setPending(true);
    try {
      await changePassword({ newPassword });
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't save your password. Try again.");
    } finally {
      setPending(false);
    }
  };

  const onSignOut = async () => {
    if (pending || signingOut) return;
    setSigningOut(true);
    setError(null);
    try {
      await logout();
      onSignedOut();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Couldn't sign out. Try again.");
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <main className="auth-canvas flex min-h-screen items-center justify-center px-6 py-12">
      <div className="w-full max-w-[420px] rounded-card border border-border bg-surface p-10 shadow-quiet">
        <div className="flex items-center gap-3">
          <Mark className="h-9 w-9 text-accent" />
          <span className="text-[20px] font-semibold tracking-[-0.02em] text-ink">stored</span>
        </div>

        <h1 className="mt-9 text-[20px] font-semibold tracking-[-0.01em] text-ink">
          Set a new password
        </h1>
        <p className="mt-2 text-[14px] leading-6 text-subtle">
          You signed in with your first-run password. Choose the password you'll use from now on.
        </p>

        <form className="mt-7" onSubmit={(event) => void onSubmit(event)} aria-busy={pending}>
          <label htmlFor="new-password" className="block text-[14px] font-medium text-ink">
            New password
          </label>
          <input
            ref={newRef}
            id="new-password"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => {
              setNewPassword(event.target.value);
              setError(null);
              setInvalidField(null);
            }}
            disabled={pending || signingOut}
            aria-invalid={invalidField === "new"}
            aria-describedby={error !== null ? "set-password-error" : "password-hint"}
            className={`mt-2 ${inputClass(invalidField === "new")}`}
          />
          <p id="password-hint" className="mt-2 text-[13px] leading-5 text-subtle">
            At least 12 characters.
          </p>

          <label htmlFor="confirm-password" className="mt-5 block text-[14px] font-medium text-ink">
            Confirm new password
          </label>
          <input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              setError(null);
              setInvalidField(null);
            }}
            disabled={pending || signingOut}
            aria-invalid={invalidField === "confirm"}
            aria-describedby={error !== null ? "set-password-error" : undefined}
            className={`mt-2 ${inputClass(invalidField === "confirm")}`}
          />

          {error !== null && (
            <p
              id="set-password-error"
              role="alert"
              className="mt-3 text-[13px] leading-5 text-danger"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={pending || signingOut}
            aria-busy={pending}
            className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-control bg-accent text-[14px] font-medium text-surface transition-opacity duration-150 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
          >
            {pending && (
              <Loader2 aria-hidden="true" className="spinner h-4 w-4" strokeWidth={1.75} />
            )}
            {pending ? "Saving…" : "Save password"}
          </button>
        </form>

        <div className="mt-6 border-t border-border pt-5 text-center">
          <button
            type="button"
            onClick={() => void onSignOut()}
            disabled={pending || signingOut}
            aria-busy={signingOut}
            className="text-[13px] font-medium text-subtle transition-colors duration-150 hover:text-ink disabled:cursor-not-allowed"
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </div>
    </main>
  );
}
