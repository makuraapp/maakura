"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { RotateCw, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { retryDeploymentAction } from "@/features/crawlers/actions/crawler-actions"

interface RetryDeploymentButtonProps {
  deploymentId: string
  projectId: string
}

export function RetryDeploymentButton({
  deploymentId,
  projectId,
}: RetryDeploymentButtonProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  function handleRetry() {
    startTransition(async () => {
      const result = await retryDeploymentAction(deploymentId, projectId)
      if (result.success) {
        router.refresh()
      }
    })
  }

  return (
    <Button
      onClick={handleRetry}
      disabled={isPending}
      variant="outline"
      className="gap-2"
    >
      {isPending ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <RotateCw className="size-4" />
      )}
      <span>{isPending ? "Building..." : "Retry Build"}</span>
    </Button>
  )
}
