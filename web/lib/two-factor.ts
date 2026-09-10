import * as OTPAuth from "otpauth"
import { createHash, randomBytes } from "crypto"
import { db } from "@/lib/prisma"

const ISSUER = "MAAKURA"

export function generateTOTPSecret(email: string): { secret: string; uri: string } {
  const totp = new OTPAuth.TOTP({
    issuer: ISSUER,
    label: email,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: new OTPAuth.Secret({ size: 20 }),
  })

  return {
    secret: totp.secret.base32,
    uri: totp.toString(),
  }
}

export function verifyTOTP(secret: string, token: string): boolean {
  const totp = new OTPAuth.TOTP({
    issuer: ISSUER,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secret),
  })

  const delta = totp.validate({ token, window: 1 })
  return delta !== null
}

export function generateBackupCodes(count = 8): string[] {
  const codes: string[] = []
  for (let i = 0; i < count; i++) {
    const bytes = randomBytes(4)
    const code = bytes.toString("hex").toUpperCase()
    codes.push(`${code.slice(0, 4)}-${code.slice(4)}`)
  }
  return codes
}

export function hashBackupCode(code: string): string {
  return createHash("sha256").update(code.replace("-", "").toLowerCase()).digest("hex")
}

export async function getTwoFactorStatus(userId: string): Promise<{
  enabled: boolean
  backupCodesRemaining: number
}> {
  const rows = await db.sql<{
    two_factor_enabled: boolean
    backup_codes: string
  }>`
    SELECT two_factor_enabled, backup_codes
    FROM users WHERE id = ${userId}::uuid LIMIT 1
  `

  if (!rows[0]) return { enabled: false, backupCodesRemaining: 0 }

  let codes: string[] = []
  try {
    const raw = rows[0].backup_codes
    codes = typeof raw === "string" ? JSON.parse(raw) : Array.isArray(raw) ? raw : []
  } catch {
    codes = []
  }

  return {
    enabled: rows[0].two_factor_enabled,
    backupCodesRemaining: codes.length,
  }
}

export async function enableTwoFactor(userId: string, secret: string): Promise<{ backupCodes: string[] }> {
  const backupCodes = generateBackupCodes()
  const hashedCodes = backupCodes.map(hashBackupCode)

  await db.sql`
    UPDATE users
    SET two_factor_enabled = true,
        two_factor_secret = ${secret},
        backup_codes = ${JSON.stringify(hashedCodes)}::jsonb,
        updated_at = NOW()
    WHERE id = ${userId}::uuid
  `

  return { backupCodes }
}

export async function disableTwoFactor(userId: string): Promise<void> {
  await db.sql`
    UPDATE users
    SET two_factor_enabled = false,
        two_factor_secret = NULL,
        backup_codes = '[]'::jsonb,
        updated_at = NOW()
    WHERE id = ${userId}::uuid
  `
}

export async function verifyTwoFactorLogin(userId: string, token: string): Promise<{ success: boolean; error?: string }> {
  const rows = await db.sql<{
    two_factor_enabled: boolean
    two_factor_secret: string | null
    backup_codes: string
  }>`
    SELECT two_factor_enabled, two_factor_secret, backup_codes
    FROM users WHERE id = ${userId}::uuid LIMIT 1
  `

  if (!rows[0] || !rows[0].two_factor_enabled) {
    return { success: true }
  }

  // Try TOTP first
  if (rows[0].two_factor_secret) {
    if (verifyTOTP(rows[0].two_factor_secret, token)) {
      return { success: true }
    }
  }

  // Try backup codes
  const hashedInput = hashBackupCode(token)
  let codes: string[] = []
  try {
    const raw = rows[0].backup_codes
    codes = typeof raw === "string" ? JSON.parse(raw) : Array.isArray(raw) ? raw : []
  } catch {
    codes = []
  }
  const codeIndex = codes.indexOf(hashedInput)

  if (codeIndex !== -1) {
    codes.splice(codeIndex, 1)
    await db.sql`
      UPDATE users
      SET backup_codes = ${JSON.stringify(codes)}::jsonb,
          updated_at = NOW()
      WHERE id = ${userId}::uuid
    `
    return { success: true }
  }

  return { success: false, error: "Invalid verification code" }
}
