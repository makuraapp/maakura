"use client"

import { useRouter } from "next/navigation"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { cn } from "@/lib/utils"
import { pageTitle, pageDescription } from "@/lib/ui-classes"

interface PageHeaderProps {
  title: string
  description?: string
  actions?: React.ReactNode
  badge?: React.ReactNode
  className?: string
  backHref?: string
  showBackButton?: boolean
}

export function PageHeader({
  title,
  description,
  actions,
  badge,
  className,
  backHref,
  showBackButton,
}: PageHeaderProps) {
  const router = useRouter()

  return (
    <div
      className={cn(
        "flex flex-col md:flex-row md:items-start md:justify-between gap-4 pb-5 border-b border-border mb-6 w-full",
        className
      )}
    >
      <div className="space-y-1.5 flex-1">
        <div className="flex flex-wrap items-center gap-3">
          {(showBackButton || backHref) && (
            backHref ? (
              <Link
                href={backHref}
                className="inline-flex items-center text-xs text-muted-foreground hover:text-foreground font-medium transition-colors cursor-pointer rounded hover:bg-muted/50"
              >
                <ArrowLeft className="size-4" />
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => router.back()}
                className="inline-flex items-center text-xs text-muted-foreground hover:text-foreground font-medium transition-colors cursor-pointer rounded hover:bg-muted/50"
              >
                <ArrowLeft className="size-4" />
              </button>
            )
          )}
          <h1 className={pageTitle}>{title}</h1>
          {badge}
        </div>
        {description && (
          <p className={pageDescription}>
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex items-center gap-3 shrink-0 pt-0.5">{actions}</div>}
    </div>
  )
}
