import { withBase } from "../basePath";
import { Mark } from "./Login";

export function NotFound() {
  return (
    <main className="auth-canvas flex min-h-screen items-center justify-center px-6 py-12">
      <div className="w-full max-w-[420px] rounded-card border border-border bg-surface p-10 text-center shadow-quiet">
        <div className="flex justify-center">
          <Mark className="h-9 w-9 text-accent" />
        </div>
        <h1 className="mt-7 text-[20px] font-semibold tracking-[-0.01em] text-ink">
          Page not found
        </h1>
        <p className="mt-2 text-[14px] leading-6 text-subtle">
          That page doesn't exist or isn't available here.
        </p>
        <a
          href={withBase("/files")}
          className="mt-7 inline-flex h-11 items-center justify-center rounded-control bg-accent px-5 text-[14px] font-medium text-surface transition-opacity duration-150 hover:opacity-90"
        >
          Go to your files
        </a>
      </div>
    </main>
  );
}
