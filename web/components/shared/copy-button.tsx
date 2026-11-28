"use client"

import { useState } from "react"
import { Check, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { toast } from "sonner"

interface CopyButtonProps {
  value: string
  label?: string
  className?: string
  size?: "default" | "sm" | "xs" | "icon" | "icon-xs" | "icon-sm"
}

export function CopyButton({
  value,
  label = "Copied to clipboard",
  className,
  size = "icon-xs",
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false)

  const onCopy = (e: React.MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    if (!value) return
    navigator.clipboard.writeText(value)
    setCopied(true)
    toast.success(label)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <Button
      variant="ghost"
      size={size}
      onClick={onCopy}
      className={cn("relative text-muted-foreground hover:text-foreground", className)}
      title="Copy to clipboard"
    >
      {copied ? (
        <Check className="size-3 text-emerald-500" />
      ) : (
        <Copy className="size-3" />
      )}
      <span className="sr-only">Copy</span>
    </Button>
  )
}
