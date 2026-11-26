export default function Loading() {
  return (
    <div className="space-y-6 w-full animate-pulse">
      {/* Header Skeleton */}
      <div className="space-y-2 pb-5 border-b border-border">
        <div className="h-6 w-48 bg-muted rounded-md" />
        <div className="h-4 w-96 bg-muted/60 rounded-md" />
      </div>

      {/* Metrics Row Skeleton - 3 Column Layout matching modern SaaS cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-5">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-border/70 bg-card p-5 md:p-6 shadow-xs flex flex-col justify-between h-[134px]"
          >
            <div className="h-3.5 w-24 bg-muted rounded" />
            <div className="flex items-end justify-between gap-3 pt-3">
              <div className="space-y-2 flex-1">
                <div className="h-7 w-24 bg-muted/80 rounded" />
                <div className="h-4 w-28 bg-muted/40 rounded-md" />
              </div>
              <div className="size-6 bg-muted/40 rounded shrink-0 mb-0.5" />
            </div>
          </div>
        ))}
      </div>

      {/* Content Skeleton */}
      <div className="space-y-3 pt-2">
        <div className="h-4 w-36 bg-muted rounded" />
        <div className="rounded-2xl border border-border/70 bg-card p-6 space-y-3">
          <div className="h-4 w-full bg-muted/40 rounded" />
          <div className="h-4 w-3/4 bg-muted/30 rounded" />
          <div className="h-4 w-5/6 bg-muted/20 rounded" />
        </div>
      </div>
    </div>
  )
}