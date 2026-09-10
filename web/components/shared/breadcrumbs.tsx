import Link from "next/link"
import { breadcrumbRow } from "@/lib/ui-classes"
import { cn } from "@/lib/utils"

interface BreadcrumbsProps {
  items: { label: string; href?: string }[]
  className?: string
}

/**
 * Standard breadcrumb trail used on all detail pages:
 * Projects / My Project / Spiders / My Spider
 */
export function Breadcrumbs({ items, className }: BreadcrumbsProps) {
  return (
    <div className={cn(breadcrumbRow, className)}>
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1
        return (
          <span key={`${item.label}-${idx}`} className="flex items-center gap-2 min-w-0">
            {idx > 0 && <span>/</span>}
            {item.href && !isLast ? (
              <Link href={item.href} className="hover:text-foreground transition-colors">
                {item.label}
              </Link>
            ) : (
              <span
                className={cn(
                  "truncate",
                  isLast ? "text-foreground font-semibold" : undefined
                )}
              >
                {item.label}
              </span>
            )}
          </span>
        )
      })}
    </div>
  )
}
