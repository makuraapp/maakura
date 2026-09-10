"use client"

import Image from "next/image"

export function PageLoader() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center min-h-[60vh] gap-6">
      <Image
        src="/logo-for-light-name-side.png"
        alt="MAAKURA"
        width={160}
        height={48}
        className="dark:hidden h-10 w-auto object-contain"
        priority
      />
      <Image
        src="/logo-for-dark-name-side.png"
        alt="MAAKURA"
        width={160}
        height={48}
        className="hidden dark:block h-10 w-auto object-contain"
        priority
      />
      <div className="flex items-center gap-1.5">
        <span className="size-1.5 rounded-full bg-primary animate-bounce [animation-delay:-0.3s]" />
        <span className="size-1.5 rounded-full bg-primary animate-bounce [animation-delay:-0.15s]" />
        <span className="size-1.5 rounded-full bg-primary animate-bounce" />
      </div>
    </div>
  )
}
