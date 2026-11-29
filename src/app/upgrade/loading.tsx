export default function UpgradeLoading() {
  return (
    <div className="max-w-3xl mx-auto py-4 sm:py-8 animate-pulse">
      <div className="mb-8 flex flex-col items-center gap-2">
        <div className="h-8 w-64 rounded bg-muted" />
        <div className="h-4 w-72 max-w-full rounded bg-muted" />
      </div>
      <div className="mx-auto mb-10 h-11 w-56 rounded-full bg-muted" />
      <div className="grid gap-6 md:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="rounded-2xl border border-border bg-card h-[420px]" />
        ))}
      </div>
    </div>
  );
}
