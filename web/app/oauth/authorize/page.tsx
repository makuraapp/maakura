import { redirect } from "next/navigation"
import Image from "next/image"
import { auth } from "@/auth"
import { McpOAuthService } from "@/lib/mcp/mcp-oauth"
import { OAuthConsentCard } from "./consent-card"

export const metadata = {
  title: "Authorize MCP Client",
}

export const dynamic = "force-dynamic"

export default async function OAuthAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const pick = (key: string) => {
    const val = params[key]
    return Array.isArray(val) ? val[0] || "" : val || ""
  }

  const clientId = pick("client_id")
  const redirectUri = pick("redirect_uri")
  const responseType = pick("response_type") || "code"
  const codeChallenge = pick("code_challenge")
  const codeChallengeMethod = pick("code_challenge_method") || "S256"
  const scope = pick("scope") || "mcp:tools"
  const state = pick("state")

  // Require Maakura login first; preserve full authorize URL as callbackUrl
  const session = await auth()
  if (!session?.user?.id) {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (typeof v === "string") qs.set(k, v)
      else if (Array.isArray(v) && v[0]) qs.set(k, v[0])
    }
    const returnPath = `/oauth/authorize?${qs.toString()}`
    redirect(`/login?callbackUrl=${encodeURIComponent(returnPath)}`)
  }

  let errorMessage: string | null = null
  let clientName = "MCP Client"

  if (responseType !== "code") {
    errorMessage = `Unsupported response_type "${responseType}".`
  } else if (!clientId || !redirectUri) {
    errorMessage = "Missing required OAuth parameters (client_id or redirect_uri)."
  } else if (!codeChallenge) {
    errorMessage = "Missing required PKCE code_challenge."
  } else {
    const client = await McpOAuthService.getClient(clientId)
    if (!client) {
      errorMessage = "Unknown or unregistered MCP client."
    } else if (!client.redirectUris.includes(redirectUri)) {
      errorMessage = "The redirect_uri does not match this client's registered URLs."
    } else {
      clientName = client.clientName
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-background relative overflow-hidden">
      {/* Subtle watermark matching login */}
      <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
        <Image
          src="/logo-for-light-no-name.png"
          alt=""
          width={700}
          height={700}
          className="dark:hidden opacity-[0.02] select-none m-auto"
          priority
        />
        <Image
          src="/logo-for-dark-no-name.png"
          alt=""
          width={700}
          height={700}
          className="hidden dark:block opacity-[0.015] select-none m-auto"
          priority
        />
      </div>

      {/* Top-left Maakura Logo */}
      <div className="relative z-10 p-6 sm:p-8 pb-0">
        <Image
          src="/logo-for-light-name-side.png"
          alt="MAAKURA"
          width={140}
          height={40}
          className="dark:hidden h-8 w-auto object-contain"
          priority
        />
        <Image
          src="/logo-for-dark-name-side.png"
          alt="MAAKURA"
          width={140}
          height={40}
          className="hidden dark:block h-8 w-auto object-contain"
          priority
        />
      </div>

      {/* Centered Consent Card */}
      <div className="relative z-10 flex-1 flex items-center justify-center px-4 py-10">
        <OAuthConsentCard
          clientName={clientName}
          userName={session.user.name || session.user.email || "Maakura User"}
          userEmail={session.user.email || ""}
          clientId={clientId}
          redirectUri={redirectUri}
          codeChallenge={codeChallenge}
          codeChallengeMethod={codeChallengeMethod}
          scope={scope}
          state={state}
          errorMessage={errorMessage}
        />
      </div>
    </div>
  )
}
