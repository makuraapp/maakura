import crypto from "crypto"

function getEncryptionKey(): Buffer {
  const secret =
    process.env.ENCRYPTION_KEY ||
    process.env.NEXTAUTH_SECRET ||
    process.env.SECRET_KEY ||
    "maakura-default-secure-secret-key-32b"

  // Derive a reliable 32-byte key via SHA-256
  return crypto.createHash("sha256").update(secret).digest()
}

/**
 * Encrypt a plain object or string using AES-256-GCM
 */
export function encryptCredentials(data: Record<string, any> | string): string {
  if (!data) return ""
  const plaintext = typeof data === "string" ? data : JSON.stringify(data)
  const key = getEncryptionKey()
  const iv = crypto.randomBytes(12) // 96-bit IV for GCM

  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()

  // Format: v1:<iv_hex>:<tag_hex>:<ciphertext_hex>
  return `v1:${iv.toString("hex")}:${tag.toString("hex")}:${ciphertext.toString("hex")}`
}

/**
 * Decrypt ciphertext back into JSON object or string
 */
export function decryptCredentials<T = Record<string, any>>(encryptedStr: string | null | undefined): T | null {
  if (!encryptedStr || typeof encryptedStr !== "string" || !encryptedStr.startsWith("v1:")) {
    return null
  }

  try {
    const parts = encryptedStr.split(":")
    if (parts.length !== 4) return null

    const [, ivHex, tagHex, cipherHex] = parts
    const key = getEncryptionKey()
    const iv = Buffer.from(ivHex, "hex")
    const tag = Buffer.from(tagHex, "hex")
    const ciphertext = Buffer.from(cipherHex, "hex")

    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)
    decipher.setAuthTag(tag)

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8")

    try {
      return JSON.parse(decrypted) as T
    } catch {
      return decrypted as unknown as T
    }
  } catch (err) {
    console.error("Failed to decrypt credentials:", err)
    return null
  }
}

/**
 * Mask secret credentials for public API responses
 */
export function maskCredentials(credentials: Record<string, any> | string | null | undefined): Record<string, any> | null {
  if (!credentials) return null

  let credsObj = credentials
  if (typeof credentials === "string" && credentials.startsWith("v1:")) {
    credsObj = decryptCredentials(credentials) || {}
  }

  if (typeof credsObj !== "object" || credsObj === null) return null

  const masked: Record<string, any> = { hasCredentials: true }

  if (credsObj.accessKeyId) {
    const ak = String(credsObj.accessKeyId)
    masked.accessKeyId = ak.length > 6 ? `${ak.slice(0, 4)}••••${ak.slice(-2)}` : "••••"
  }
  if (credsObj.secretAccessKey) {
    masked.hasSecretKey = true
  }
  if (credsObj.sessionToken) {
    masked.hasSessionToken = true
  }

  return masked
}
