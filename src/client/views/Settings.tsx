import { Loader2 } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { ApiError } from "../api";
import { getAppUrl } from "../basePath";
import { changePassword } from "../session";
import { type ThemePreference, useThemePreference } from "../theme";
import { useToast } from "../ui/Toast";
import { AppShell } from "./shell";

const MIN_LENGTH = 12;
const MAX_LENGTH = 1024;
const APP_VERSION = __APP_VERSION__ || "0.0.0";
const APPEARANCE_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string }> = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function inputClass(invalid: boolean): string {
  return `h-11 w-full rounded-control border bg-surface px-4 text-[14px] text-ink transition-colors duration-150 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
    invalid
      ? "border-danger focus:border-danger"
      : "border-border hover:border-subtle/50 focus:border-accent"
  }`;
}

export function Settings({ onSignedOut }: { onSignedOut: () => void }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [invalidField, setInvalidField] = useState<"current" | "new" | "confirm" | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const currentRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const { preference, setPreference } = useThemePreference();

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setError(null);

    if (currentPassword === "") {
      setInvalidField("current");
      setError("Enter your current password.");
      currentRef.current?.focus();
      return;
    }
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
      await changePassword({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast("Password updated.", "success");
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Couldn't update your password. Try again.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <AppShell title="Settings" onSignedOut={onSignedOut}>
      <h2 className="text-[20px] font-semibold tracking-[-0.01em] text-ink">Settings</h2>

      <section className="mt-8 rounded-card border border-border bg-surface p-8 shadow-quiet">
        <h3 className="text-[16px] font-semibold text-ink">Account</h3>
        <p className="mt-1.5 text-[14px] leading-6 text-subtle">Change your admin password.</p>

        <form
          className="mt-6 max-w-[420px]"
          onSubmit={(event) => void onSubmit(event)}
          aria-busy={pending}
        >
          <label htmlFor="current-password" className="block text-[14px] font-medium text-ink">
            Current password
          </label>
          <input
            ref={currentRef}
            id="current-password"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => {
              setCurrentPassword(event.target.value);
              setError(null);
              setInvalidField(null);
            }}
            disabled={pending}
            aria-invalid={invalidField === "current"}
            aria-describedby={error !== null ? "settings-error" : undefined}
            className={`mt-2 ${inputClass(invalidField === "current")}`}
          />

          <label
            htmlFor="settings-new-password"
            className="mt-5 block text-[14px] font-medium text-ink"
          >
            New password
          </label>
          <input
            id="settings-new-password"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => {
              setNewPassword(event.target.value);
              setError(null);
              setInvalidField(null);
            }}
            disabled={pending}
            aria-invalid={invalidField === "new"}
            aria-describedby={error !== null ? "settings-error" : "settings-password-hint"}
            className={`mt-2 ${inputClass(invalidField === "new")}`}
          />
          <p id="settings-password-hint" className="mt-2 text-[13px] leading-5 text-subtle">
            At least 12 characters.
          </p>

          <label
            htmlFor="settings-confirm-password"
            className="mt-5 block text-[14px] font-medium text-ink"
          >
            Confirm new password
          </label>
          <input
            id="settings-confirm-password"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              setError(null);
              setInvalidField(null);
            }}
            disabled={pending}
            aria-invalid={invalidField === "confirm"}
            aria-describedby={error !== null ? "settings-error" : undefined}
            className={`mt-2 ${inputClass(invalidField === "confirm")}`}
          />

          {error !== null && (
            <p id="settings-error" role="alert" className="mt-3 text-[13px] leading-5 text-danger">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={pending}
            aria-busy={pending}
            className="mt-6 flex h-11 items-center justify-center gap-2 rounded-control bg-accent px-5 text-[14px] font-medium text-surface transition-opacity duration-150 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
          >
            {pending && (
              <Loader2 aria-hidden="true" className="spinner h-4 w-4" strokeWidth={1.75} />
            )}
            {pending ? "Updating…" : "Update password"}
          </button>
        </form>
      </section>

      <section className="mt-6 rounded-card border border-border bg-surface px-8 py-5 shadow-quiet">
        <h3 className="text-[15px] font-semibold text-ink">Appearance</h3>
        <p className="mt-1 text-[13px] text-subtle">
          Follows your system unless you choose otherwise.
        </p>
        <div
          role="radiogroup"
          aria-label="Appearance"
          className="mt-4 inline-flex rounded-control border border-border bg-canvas p-1"
        >
          {APPEARANCE_OPTIONS.map((option) => {
            const selected = preference === option.value;
            return (
              // biome-ignore lint/a11y/useSemanticElements: segmented control uses buttons with role=radio for aria-checked state
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setPreference(option.value)}
                className={`rounded-control px-4 py-1.5 text-[13px] transition-colors duration-150 ${
                  selected ? "bg-accent-soft font-medium text-accent" : "text-subtle hover:text-ink"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </section>

      <section className="mt-6 rounded-card border border-border bg-surface px-8 py-5 shadow-quiet">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-[15px] font-semibold text-ink">About</h3>
            <p className="mt-1 text-[13px] text-subtle">
              A private-by-default home for your files.
            </p>
          </div>
          <div className="text-right text-[13px] text-subtle">
            <span className="font-medium text-ink">stored</span>
            <span className="ml-2">v{APP_VERSION}</span>
          </div>
        </div>
        <div className="mt-4 border-t border-border pt-4">
          <span className="block text-[13px] font-medium text-subtle">App URL</span>
          <span className="mt-1 block break-all text-[13px] text-ink">{getAppUrl()}</span>
        </div>
      </section>
    </AppShell>
  );
}
