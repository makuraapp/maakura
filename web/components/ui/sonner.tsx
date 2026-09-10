"use client"

import { useTheme } from "@/components/theme-provider"
import { Toaster as Sonner, ToasterProps } from "sonner"

export function Toaster({ ...props }: ToasterProps) {
  const { resolvedTheme } = useTheme()

  return (
    <Sonner
      theme={resolvedTheme as "light" | "dark"}
      className="toaster group font-sans"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-card group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg group-[.toaster]:rounded-md text-xs",
          description: "group-[.toast]:text-muted-foreground text-xs",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground text-xs font-medium",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground text-xs font-medium",
          error:
            "group-[.toast]:bg-destructive/10 group-[.toast]:text-destructive group-[.toast]:border-destructive/30",
          success:
            "group-[.toast]:bg-emerald-500/10 group-[.toast]:text-emerald-600 dark:group-[.toast]:text-emerald-400 group-[.toast]:border-emerald-500/30",
          warning:
            "group-[.toast]:bg-amber-500/10 group-[.toast]:text-amber-600 dark:group-[.toast]:text-amber-400 group-[.toast]:border-amber-500/30",
          info:
            "group-[.toast]:bg-blue-500/10 group-[.toast]:text-blue-600 dark:group-[.toast]:text-blue-400 group-[.toast]:border-blue-500/30",
        },
      }}
      {...props}
    />
  )
}
