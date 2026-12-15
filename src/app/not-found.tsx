import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      <div className="rounded-lg border border-rule bg-surface p-8 sm:p-12">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-muted">
          Sheet not found
        </p>
        <h1 className="mt-3 font-serif text-3xl font-semibold text-ink">This page is not on the desk</h1>
        <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-ink-muted">
          The address you opened does not match a page in Domain Architect Workbench.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex h-9 items-center justify-center rounded-md border border-primary bg-primary px-3.5 text-sm font-medium text-primary-ink transition-colors hover:border-primary-hover hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          Back to dashboard
        </Link>
      </div>
    </main>
  );
}
