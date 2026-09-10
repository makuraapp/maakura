export default function Loading() {
  return (
    <div className="space-y-6 w-full animate-pulse">
      {/* Header Skeleton */}
      <div className="space-y-2 pb-5 border-b border-border">
        <div className="h-6 w-48 bg-muted rounded-md" />
        <div className="h-4 w-96 bg-muted/60 rounded-md" />
      </div>

      {/* Metrics Row Skeleton */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="p-3.5 rounded-md border border-border bg-card/60 space-y-2">
            <div className="h-3 w-16 bg-muted rounded" />
            <div className="h-6 w-20 bg-muted/80 rounded" />
            <div className="h-2.5 w-24 bg-muted/40 rounded" />
          </div>
        ))}
      </div>

      {/* Content Skeleton */}
      <div className="space-y-3 pt-2">
        <div className="h-4 w-36 bg-muted rounded" />
        <div className="rounded-md border border-border bg-card/60 p-6 space-y-3">
          <div className="h-4 w-full bg-muted/40 rounded" />
          <div className="h-4 w-3/4 bg-muted/30 rounded" />
          <div className="h-4 w-5/6 bg-muted/20 rounded" />
        </div>
      </div>
    </div>
  )
}