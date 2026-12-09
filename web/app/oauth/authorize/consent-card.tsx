"use client"

import { useState } from "react"
import Link from "next/link"
import {
  Check,
  Loader2,
  AlertCircle,
  ShieldCheck,
  ArrowLeftRight,
  FolderGit2,
  Play,
  Database,
  Globe,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
} from "lucide-react"
import { McpIcon } from "@/components/icons/mcp-icon"
import {
  ClaudeIcon,
  CursorIcon,
  AntigravityIcon,
  OpenAiIcon,
  N8nIcon,
} from "@/components/icons/client-icons"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

interface OAuthConsentCardProps {
  clientName: string
  userName: string
  userEmail: string
  clientId: string
  redirectUri: string
  codeChallenge: string
  codeChallengeMethod: string
  scope: string
  state: string
  errorMessage: string | null
}

function getClientIcon(clientName: string) {
  const lower = clientName.toLowerCase()
  if (lower.includes("claude") || lower.includes("anthropic")) return ClaudeIcon
  if (lower.includes("cursor")) return CursorIcon
  if (lower.includes("antigravity") || lower.includes("gemini")) return AntigravityIcon
  if (lower.includes("openai") || lower.includes("chatgpt") || lower.includes("codex")) return OpenAiIcon
  if (lower.includes("n8n")) return N8nIcon
  return Globe
}

function getRedirectHost(redirectUri: string): string | null {
  try {
    return new URL(redirectUri).host
  } catch {
    return null
  }
}

export function OAuthConsentCard({
  clientName,
  userName,
  userEmail,
  clientId,
  redirectUri,
  codeChallenge,
  codeChallengeMethod,
  scope,
  state,
  errorMessage,
}: OAuthConsentCardProps) {
  const [submitting, setSubmitting] = useState<"approve" | "deny" | null>(null)
  const [error, setError] = useState<string | null>(errorMessage)
  const [completedRedirect, setCompletedRedirect] = useState<string | null>(null)

  const ClientBrandIcon = getClientIcon(clientName)
  const redirectHost = getRedirectHost(redirectUri)
  const userInitial = (userName || userEmail || "U").trim().charAt(0).toUpperCase()

  const handleDecision = async (decision: "approve" | "deny") => {
    setSubmitting(decision)
    setError(null)
    try {
      const res = await fetch("/api/oauth/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          clientId,
          redirectUri,
          codeChallenge,
          codeChallengeMethod,
          scope,
          state,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.redirectTo) {
        setError(data.error || "Authorization failed.")
        setSubmitting(null)
        return
      }
      if (decision === "approve") {
        setCompletedRedirect(data.redirectTo)
        setSubmitting(null)
        window.setTimeout(() => {
          window.location.href = data.redirectTo
        }, 1500)
        return
      }
      window.location.href = data.redirectTo
    } catch (err: any) {
      setError(err?.message || "Unexpected error during authorization.")
      setSubmitting(null)
    }
  }

  return (
    <Card className="w-full max-w-xl rounded-lg border-border/80 shadow-sm">
      <CardContent className="p-6 sm:p-8 space-y-6">
        {/* Connection Visual Header */}
        <div className="flex flex-col items-center text-center space-y-4">
          <div className="flex items-center gap-3">
            <div className="size-12 rounded-xl border border-border bg-muted/40 text-foreground flex items-center justify-center shadow-2xs">
              <ClientBrandIcon className="size-5" />
            </div>
            <ArrowLeftRight className="size-4 text-muted-foreground" />
            <div className="size-12 rounded-xl border border-primary/20 bg-primary/10 text-primary flex items-center justify-center shadow-2xs">
              <McpIcon className="size-5" />
            </div>
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Authorize {clientName}
            </h1>
            <p className="text-sm text-muted-foreground max-w-md">
              <span className="font-medium text-foreground">{clientName}</span> is requesting access to your Maakura workspace via MCP.
            </p>
          </div>
        </div>

        {completedRedirect ? (
          <div className="space-y-5 text-center py-2">
            <div className="mx-auto size-12 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <CheckCircle2 className="size-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-semibold text-foreground">
                Connected to {clientName}
              </h2>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Authorization complete. Redirecting back to{" "}
                <span className="font-medium text-foreground">{clientName}</span> — you can safely close this window if it doesn&apos;t close automatically.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <a href={completedRedirect}>
                <Button size="sm" className="gap-1.5 cursor-pointer">
                  <ExternalLink className="size-3.5" />
                  <span>Open {clientName}</span>
                </Button>
              </a>
              <Link href="/">
                <Button variant="outline" size="sm" className="gap-1.5 cursor-pointer">
                  <ArrowLeft className="size-3.5" />
                  <span>Back to Dashboard</span>
                </Button>
              </Link>
            </div>
          </div>
        ) : error ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            <div className="flex justify-center">
              <Link href="/">
                <Button variant="outline" size="sm" className="gap-1.5 cursor-pointer">
                  <ArrowLeft className="size-3.5" />
                  <span>Back to Dashboard</span>
                </Button>
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Signed-in Account */}
            <div className="flex items-center justify-between gap-3 rounded-md border border-border/80 bg-muted/30 px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="size-9 rounded-full bg-primary/15 text-primary font-semibold text-sm flex items-center justify-center shrink-0">
                  {userInitial}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{userName}</p>
                  {userEmail && userEmail !== userName && (
                    <p className="text-xs text-muted-foreground truncate">{userEmail}</p>
                  )}
                </div>
              </div>
              <span className="text-[11px] font-medium text-muted-foreground bg-background border border-border/70 px-2 py-0.5 rounded shrink-0">
                Signed in
              </span>
            </div>

            {/* Permissions List */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground uppercase tracking-wide">
                <ShieldCheck className="size-3.5 text-emerald-500" />
                <span>Requested Permissions</span>
              </div>
              <div className="rounded-md border border-border/80 divide-y divide-border/60">
                <div className="flex items-start gap-3 px-4 py-3">
                  <FolderGit2 className="size-4 text-muted-foreground shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium text-foreground">Inspect projects &amp; spiders</p>
                    <p className="text-xs text-muted-foreground">View repositories, deployments, schedules, and spider definitions.</p>
                  </div>
                </div>
                <div className="flex items-start gap-3 px-4 py-3">
                  <Play className="size-4 text-muted-foreground shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium text-foreground">Trigger &amp; manage crawl runs</p>
                    <p className="text-xs text-muted-foreground">Start, monitor, and stop spider executions using your workspace role.</p>
                  </div>
                </div>
                <div className="flex items-start gap-3 px-4 py-3">
                  <Database className="size-4 text-muted-foreground shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium text-foreground">Read logs &amp; scraped data</p>
                    <p className="text-xs text-muted-foreground">Access run logs, diagnostics, and extracted dataset items.</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <Button
                type="button"
                variant="outline"
                disabled={submitting !== null}
                onClick={() => handleDecision("deny")}
                className="h-10 gap-1.5 cursor-pointer"
              >
                {submitting === "deny" && <Loader2 className="size-4 animate-spin" />}
                <span>Deny</span>
              </Button>
              <Button
                type="button"
                disabled={submitting !== null}
                onClick={() => handleDecision("approve")}
                className="h-10 gap-1.5 cursor-pointer"
              >
                {submitting === "approve" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Check className="size-4" />
                )}
                <span>Approve &amp; Connect</span>
              </Button>
            </div>

            {/* Footer Note */}
            <div className="text-center space-y-1 pt-1 border-t border-border/60">
              {redirectHost && (
                <p className="text-xs text-muted-foreground pt-2">
                  Authorizing will redirect you to <span className="font-mono text-foreground">{redirectHost}</span>
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                You can disconnect this client anytime in{" "}
                <Link href="/integrations/mcp" className="font-medium text-foreground hover:text-primary underline underline-offset-2">
                  Integrations &gt; AI Agents (MCP)
                </Link>
                .
              </p>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
