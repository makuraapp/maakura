"use client"

import type { CSSProperties } from "react"
import { useTheme } from "@/components/theme-provider"
import { Toaster as Sonner, ToasterProps } from "sonner"

export function Toaster({ richColors: _richColors, ...props }: ToasterProps) {
  const { resolvedTheme } = useTheme()
  void _richColors

  return (
    <Sonner
      theme={resolvedTheme as "light" | "dark"}
      className="toaster group font-sans"
      style={
        {
          "--normal-bg": "var(--card)",
          "--normal-text": "var(--foreground)",
          "--normal-border": "var(--border)",
        } as CSSProperties
      }
      toastOptions={{
        classNames: {
          toast:
            "group toast !bg-card !text-foreground !border !border-border !shadow-lg !rounded-md text-xs",
          title: "!text-foreground font-medium text-xs",
          description: "!text-muted-foreground text-xs",
          closeButton:
            "!bg-card !text-muted-foreground !border !border-border hover:!bg-muted hover:!text-foreground",
          actionButton:
            "!bg-primary !text-primary-foreground text-xs font-medium",
          cancelButton:
            "!bg-muted !text-muted-foreground text-xs font-medium",
          error:
            "!bg-red-50 !text-red-900 !border-red-200 dark:!bg-red-950/90 dark:!text-red-100 dark:!border-red-900/60",
          success:
            "!bg-emerald-50 !text-emerald-900 !border-emerald-200 dark:!bg-emerald-950/90 dark:!text-emerald-100 dark:!border-emerald-900/60",
          warning:
            "!bg-amber-50 !text-amber-900 !border-amber-200 dark:!bg-amber-950/90 dark:!text-amber-100 dark:!border-amber-900/60",
          info:
            "!bg-sky-50 !text-sky-900 !border-sky-200 dark:!bg-sky-950/90 dark:!text-sky-100 dark:!border-sky-900/60",
        },
      }}
      {...props}
    />
  )
}
