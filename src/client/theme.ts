import { useSyncExternalStore } from "react";

export const THEME_STORAGE_KEY = "stored.theme";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: "#F7F7F4",
  dark: "#121418",
};

const listeners = new Set<() => void>();
let initialized = false;

export function normalizeThemePreference(value: unknown): ThemePreference {
  return value === "system" || value === "light" || value === "dark" ? value : "system";
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  return preference === "system" ? (systemPrefersDark ? "dark" : "light") : preference;
}

function systemPrefersDark(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
    );
  } catch {
    return false;
  }
}

export function getThemePreference(): ThemePreference {
  try {
    return normalizeThemePreference(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

export function applyTheme(preference: ThemePreference): void {
  const theme = resolveTheme(preference, systemPrefersDark());
  try {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = THEME_COLORS[theme];
  } catch {
    // DOM unavailable; nothing to apply.
  }
}

function notifyListeners(): void {
  for (const listener of listeners) listener();
}

export function setThemePreference(preference: ThemePreference): void {
  const normalized = normalizeThemePreference(preference);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, normalized);
  } catch {
    // Storage unavailable; apply for this session anyway.
  }
  applyTheme(normalized);
  notifyListeners();
}

function onSystemChange(): void {
  applyTheme(getThemePreference());
  notifyListeners();
}

function onStorage(event: StorageEvent): void {
  if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
  applyTheme(getThemePreference());
  notifyListeners();
}

export function initTheme(): void {
  if (initialized) return;
  initialized = true;
  applyTheme(getThemePreference());
  try {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", onSystemChange);
    }
  } catch {
    // matchMedia unavailable; keep the applied theme.
  }
  try {
    window.addEventListener("storage", onStorage);
  } catch {
    // Window unavailable; keep the applied theme.
  }
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useThemePreference(): {
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
} {
  const preference = useSyncExternalStore(subscribeTheme, getThemePreference, getThemePreference);
  return { preference, setPreference: setThemePreference };
}
