"use client"

import Image from "next/image"

export function InlineLoader({ text = "Loading..." }: { text?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 gap-4">
      <Image
        src="/logo-for-light-name-side.png"
        alt="MAAKURA"
        width={120}
        height={36}
        className="dark:hidden h-8 w-auto object-contain opacity-60"
        priority
      />
      <Image
        src="/logo-for-dark-name-side.png"
        alt="MAAKURA"
        width={120}
        height={36}
        className="hidden dark:block h-8 w-auto object-contain opacity-60"
        priority
      />
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1">
          <span className="size-1 rounded-full bg-primary animate-bounce [animation-delay:-0.3s]" />
          <span className="size-1 rounded-full bg-primary animate-bounce [animation-delay:-0.15s]" />
          <span className="size-1 rounded-full bg-primary animate-bounce" />
        </div>
        <span className="text-xs text-muted-foreground">{text}</span>
      </div>
    </div>
  )
}
