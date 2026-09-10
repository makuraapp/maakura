export default function Loading() {
  return (
    <div className="space-y-6 w-full">
      <div className="h-5 w-96 bg-muted/40 rounded-sm animate-pulse" />
      <div className="h-14 w-full bg-muted/40 rounded-sm animate-pulse" />
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-24 bg-muted/40 rounded-sm animate-pulse" />
        ))}
      </div>
      <div className="h-10 w-full bg-muted/40 rounded-sm animate-pulse" />
    </div>
  )
}