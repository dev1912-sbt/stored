import { apiFetch } from "./api";

export async function createShare(path: string): Promise<{ url: string }> {
  const payload = await apiFetch<{ share: { url: string } }>("/api/shares", {
    method: "POST",
    body: { path },
  });
  return payload.share;
}

export async function removeShare(path: string): Promise<void> {
  await apiFetch<void>(`/api/shares?path=${encodeURIComponent(path)}`, { method: "DELETE" });
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText !== undefined) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to a hidden textarea when Clipboard API is unavailable or blocked.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.append(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    return copied;
  } catch {
    return false;
  }
}
