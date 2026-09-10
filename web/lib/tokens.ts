import crypto from "crypto"

export function generateDeployToken(): { rawToken: string; tokenHash: string; tokenPrefix: string } {
  // Generate high-entropy 32-byte (64 hex characters) token
  const randomBytes = crypto.randomBytes(32).toString("hex")
  const rawToken = `sp_live_${randomBytes}`
  const tokenHash = hashDeployToken(rawToken)
  const tokenPrefix = rawToken.slice(0, 16) + "..."

  return {
    rawToken,
    tokenHash,
    tokenPrefix,
  }
}

export function hashDeployToken(token: string): string {
  return crypto.createHash("sha256").update(token.trim()).digest("hex")
}
