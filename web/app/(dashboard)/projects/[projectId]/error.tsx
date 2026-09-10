"use client"

import ErrorState from "@/app/error"

export default function ProjectError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <ErrorState
      error={error}
      reset={reset}
      title="Couldn't load this project"
      description="We couldn't load this project's data. Please try again."
    />
  )
}