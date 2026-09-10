"use server"

import { auth } from "@/auth"
import { db } from "@/lib/prisma"
import { generateTOTPSecret, verifyTOTP, enableTwoFactor, disableTwoFactor, getTwoFactorStatus, hashBackupCode, generateBackupCodes } from "@/lib/two-factor"
import { revalidatePath } from "next/cache"

export async function checkTwoFactorStatus(email: string): Promise<{ userId: string | null; twoFactorEnabled: boolean }> {
  const rows = await db.sql<{ id: string; two_factor_enabled: boolean }>`
    SELECT id, two_factor_enabled FROM users WHERE email = ${email.toLowerCase().trim()} LIMIT 1
  `
  if (!rows[0]) return { userId: null, twoFactorEnabled: false }
  return { userId: rows[0].id, twoFactorEnabled: rows[0].two_factor_enabled }
}

export async function verifyTwoFactorLogin(email: string, token: string): Promise<{ success: boolean; error?: string }> {
  const rows = await db.sql<{ id: string; two_factor_enabled: boolean }>`
    SELECT id, two_factor_enabled FROM users WHERE email = ${email.toLowerCase().trim()} LIMIT 1
  `
  if (!rows[0]) return { success: false, error: "User not found" }
  if (!rows[0].two_factor_enabled) return { success: true }

  return verifyTwoFactorLoginById(rows[0].id, token)
}

async function verifyTwoFactorLoginById(userId: string, token: string): Promise<{ success: boolean; error?: string }> {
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

async function requireAuth() {
  const session = await auth()
  if (!session?.user?.id) throw new Error("Unauthorized")
  return { ...session, user: session.user! }
}

export async function getTwoFactorSetup() {
  const session = await requireAuth()
  const userId = session.user.id!

  const status = await getTwoFactorStatus(userId)
  if (status.enabled) {
    return { enabled: true, backupCodesRemaining: status.backupCodesRemaining }
  }

  const user = await db.sql<{ email: string }>`
    SELECT email FROM users WHERE id = ${userId}::uuid LIMIT 1
  `
  const email = user[0]?.email || "user@maakura.dev"

  const { secret, uri } = generateTOTPSecret(email)

  // Store the secret temporarily (not enabled yet)
  await db.sql`
    UPDATE users SET two_factor_secret = ${secret}, updated_at = NOW()
    WHERE id = ${userId}::uuid
  `

  return { enabled: false, secret, uri }
}

export async function verifyAndEnable2FA(token: string) {
  const session = await requireAuth()
  const userId = session.user.id!

  const rows = await db.sql<{ two_factor_secret: string | null }>`
    SELECT two_factor_secret FROM users WHERE id = ${userId}::uuid LIMIT 1
  `

  if (!rows[0]?.two_factor_secret) {
    return { success: false, error: "No 2FA setup in progress. Please start setup again." }
  }

  const isValid = verifyTOTP(rows[0].two_factor_secret, token)
  if (!isValid) {
    return { success: false, error: "Invalid code. Please try again." }
  }

  const { backupCodes } = await enableTwoFactor(userId, rows[0].two_factor_secret)

  try {
    revalidatePath("/settings/security")
  } catch {}

  return { success: true, backupCodes }
}

export async function disable2FA(password: string) {
  const session = await requireAuth()
  const userId = session.user.id!

  // Verify password before disabling
  const rows = await db.sql<{ password_hash: string }>`
    SELECT password_hash FROM users WHERE id = ${userId}::uuid LIMIT 1
  `
  if (!rows[0]) {
    return { success: false, error: "User not found" }
  }

  const bcrypt = await import("bcryptjs")
  const isValid = await bcrypt.compare(password, rows[0].password_hash)
  if (!isValid) {
    return { success: false, error: "Invalid password" }
  }

  await disableTwoFactor(userId)

  try {
    revalidatePath("/settings/security")
  } catch {}

  return { success: true }
}

export async function regenerateBackupCodes(password: string) {
  const session = await requireAuth()
  const userId = session.user.id!

  const rows = await db.sql<{ password_hash: string; two_factor_enabled: boolean }>`
    SELECT password_hash, two_factor_enabled FROM users WHERE id = ${userId}::uuid LIMIT 1
  `
  if (!rows[0]) {
    return { success: false, error: "User not found" }
  }

  if (!rows[0].two_factor_enabled) {
    return { success: false, error: "2FA is not enabled" }
  }

  const bcrypt = await import("bcryptjs")
  const isValid = await bcrypt.compare(password, rows[0].password_hash)
  if (!isValid) {
    return { success: false, error: "Invalid password" }
  }

  const backupCodes = generateBackupCodes()
  const hashedCodes = backupCodes.map(hashBackupCode)

  await db.sql`
    UPDATE users
    SET backup_codes = ${JSON.stringify(hashedCodes)}::jsonb,
        updated_at = NOW()
    WHERE id = ${userId}::uuid
  `

  return { success: true, backupCodes }
}
