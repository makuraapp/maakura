import net from "net"
import tls from "tls"
import https from "https"
import type { SmtpConfig, TelegramConfig } from "./types"
import { isPublicTelegramUrl } from "./formatters"

export interface SendEmailOptions {
  recipients: string[]
  subject: string
  htmlBody: string
  textBody?: string
}

/**
 * Send an email over standard SMTP / STARTTLS / SSL using native Node.js sockets.
 */
export async function sendSmtpEmail(
  config: SmtpConfig,
  options: SendEmailOptions
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const { recipients, subject, htmlBody, textBody } = options

  if (!recipients || recipients.length === 0) {
    throw new Error("No recipients specified")
  }

  const host = config.host?.trim()
  const port = Number(config.port) || 587
  const username = config.username?.trim() || ""
  const password = config.password || ""
  const fromAddress = config.fromAddress?.trim() || username
  const useTls = Boolean(config.useTls)
  const isDirectSsl = port === 465

  if (!host || !fromAddress) {
    throw new Error("SMTP host and From address are required")
  }

  return new Promise((resolve, reject) => {
    let socket: net.Socket | tls.TLSSocket
    let buffer = ""
    let currentStep = 0
    let isResolved = false

    const timeoutMs = 20000
    const timer = setTimeout(() => {
      cleanup()
      if (!isResolved) {
        isResolved = true
        reject(new Error(`SMTP connection timed out after ${timeoutMs / 1000}s`))
      }
    }, timeoutMs)

    function cleanup() {
      clearTimeout(timer)
      try {
        socket?.end()
        socket?.destroy()
      } catch { }
    }

    function send(cmd: string) {
      if (socket && !socket.destroyed) {
        socket.write(cmd + "\r\n")
      }
    }

    function onData(chunk: Buffer) {
      buffer += chunk.toString("utf-8")
      const lines = buffer.split("\r\n")
      buffer = lines.pop() || ""

      for (const line of lines) {
        if (!line.trim()) continue
        const code = parseInt(line.slice(0, 3), 10)
        const isMulti = line.charAt(3) === "-"
        if (isMulti) continue // Wait for final line of multi-line response

        handleResponse(code, line)
      }
    }

    function handleResponse(code: number, line: string) {
      try {
        if (currentStep === 0) {
          // Greeting 220
          if (code !== 220) {
            throw new Error(`SMTP Greeting failed: ${line}`)
          }
          currentStep = 1
          send(`EHLO ${host}`)
        } else if (currentStep === 1) {
          // Response to EHLO
          if (code !== 250) {
            throw new Error(`EHLO failed: ${line}`)
          }
          if (useTls && !isDirectSsl) {
            currentStep = 2
            send("STARTTLS")
          } else if (username && password) {
            currentStep = 4
            send("AUTH LOGIN")
          } else {
            currentStep = 7
            send(`MAIL FROM:<${fromAddress}>`)
          }
        } else if (currentStep === 2) {
          // Response to STARTTLS (220)
          if (code !== 220) {
            throw new Error(`STARTTLS failed: ${line}`)
          }
          currentStep = 3

          // Upgrade socket to TLS
          socket.removeAllListeners("data")
          const tlsSocket = tls.connect(
            {
              socket: socket as net.Socket,
              host: host,
              servername: host,
              rejectUnauthorized: false,
            },
            () => {
              socket = tlsSocket
              socket.on("data", onData)
              socket.on("error", onError)
              socket.on("close", () => { })
              send(`EHLO ${host}`)
            }
          )
        } else if (currentStep === 3) {
          // Post-STARTTLS EHLO response
          if (code !== 250) {
            throw new Error(`Post-TLS EHLO failed: ${line}`)
          }
          if (username && password) {
            currentStep = 4
            send("AUTH LOGIN")
          } else {
            currentStep = 7
            send(`MAIL FROM:<${fromAddress}>`)
          }
        } else if (currentStep === 4) {
          // Response to AUTH LOGIN (334)
          if (code !== 334) {
            throw new Error(`AUTH LOGIN failed: ${line}`)
          }
          currentStep = 5
          send(Buffer.from(username).toString("base64"))
        } else if (currentStep === 5) {
          // Response to username (334)
          if (code !== 334) {
            throw new Error(`SMTP Username rejected: ${line}`)
          }
          currentStep = 6
          send(Buffer.from(password).toString("base64"))
        } else if (currentStep === 6) {
          // Response to password (235)
          if (code !== 235) {
            throw new Error(`SMTP Authentication failed (bad password/credentials): ${line}`)
          }
          currentStep = 7
          send(`MAIL FROM:<${fromAddress}>`)
        } else if (currentStep === 7) {
          // Response to MAIL FROM (250)
          if (code !== 250) {
            throw new Error(`MAIL FROM rejected: ${line}`)
          }
          currentStep = 8
          send(`RCPT TO:<${recipients[0]}>`)
        } else if (currentStep >= 8 && currentStep < 8 + recipients.length) {
          // Response to RCPT TO (250 or 251)
          if (code !== 250 && code !== 251) {
            throw new Error(`Recipient rejected: ${line}`)
          }
          const nextRecipientIdx = currentStep - 8 + 1
          if (nextRecipientIdx < recipients.length) {
            currentStep++
            send(`RCPT TO:<${recipients[nextRecipientIdx]}>`)
          } else {
            currentStep = 8 + recipients.length
            send("DATA")
          }
        } else if (currentStep === 8 + recipients.length) {
          // Response to DATA (354)
          if (code !== 354) {
            throw new Error(`DATA initiation rejected: ${line}`)
          }
          currentStep = 9 + recipients.length

          const boundary = `----=_Part_${Date.now()}_${Math.random().toString(36).slice(2)}`
          const messageId = `<${Date.now()}.${Math.random().toString(36).slice(2)}@${host}>`

          const emailHeaders = [
            `Message-ID: ${messageId}`,
            `Date: ${new Date().toUTCString()}`,
            `From: ${fromAddress}`,
            `To: ${recipients.join(", ")}`,
            `Subject: ${subject}`,
            "MIME-Version: 1.0",
            `Content-Type: multipart/alternative; boundary="${boundary}"`,
            "",
            `--${boundary}`,
            'Content-Type: text/plain; charset="utf-8"',
            "Content-Transfer-Encoding: 8bit",
            "",
            textBody || htmlBody.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
            "",
            `--${boundary}`,
            'Content-Type: text/html; charset="utf-8"',
            "Content-Transfer-Encoding: 8bit",
            "",
            htmlBody,
            "",
            `--${boundary}--`,
            "",
            ".",
          ].join("\r\n")

          socket.write(emailHeaders + "\r\n")
        } else if (currentStep === 9 + recipients.length) {
          // Response to message body (250)
          if (code !== 250) {
            throw new Error(`Message rejected after data transmission: ${line}`)
          }
          currentStep = 999
          send("QUIT")
          cleanup()
          if (!isResolved) {
            isResolved = true
            resolve({ success: true })
          }
        }
      } catch (err) {
        cleanup()
        if (!isResolved) {
          isResolved = true
          reject(err)
        }
      }
    }

    function onError(err: Error) {
      cleanup()
      if (!isResolved) {
        isResolved = true
        reject(err)
      }
    }

    // Initialize Connection
    try {
      if (isDirectSsl) {
        socket = tls.connect({
          host,
          port,
          rejectUnauthorized: false,
        })
      } else {
        socket = net.createConnection({ host, port })
      }

      socket.on("data", onData)
      socket.on("error", onError)
      socket.on("close", () => { })
    } catch (err) {
      cleanup()
      if (!isResolved) {
        isResolved = true
        reject(err)
      }
    }
  })
}

/**
 * Send a message via Telegram Bot API (HTML format)
 */
export async function sendTelegramMessage(
  config: TelegramConfig,
  chatIds: string[],
  text: string,
  replyMarkup?: { inline_keyboard: { text: string; url: string }[][] }
): Promise<{ success: boolean; error?: string }> {
  const botToken = config.botToken?.trim()
  if (!botToken) {
    throw new Error("Telegram bot token is required")
  }

  const validChatIds = chatIds.filter(Boolean)
  if (validChatIds.length === 0) {
    throw new Error("No Telegram chat IDs provided")
  }

  const url = `https://api.telegram.org/bot${botToken}/sendMessage`
  const rawThreadId = config.messageThreadId?.trim() || undefined
  const threadId = rawThreadId && /^\d+$/.test(rawThreadId) ? Number(rawThreadId) : undefined

  // Sanitize replyMarkup: Telegram rejects any inline keyboard button with localhost, private IP, or invalid URL
  let sanitizedMarkup: typeof replyMarkup = undefined
  if (replyMarkup?.inline_keyboard) {
    const validKeyboard = replyMarkup.inline_keyboard
      .map((row) =>
        row.filter((btn) => Boolean(btn.url) && isPublicTelegramUrl(btn.url))
      )
      .filter((row) => row.length > 0)
    if (validKeyboard.length > 0) {
      sanitizedMarkup = { inline_keyboard: validKeyboard }
    }
  }

  const errors: string[] = []
  for (const chatId of validChatIds) {
    try {
      const response = await new Promise<{ statusCode?: number; body: string }>((resolve, reject) => {
        const request = https.request(url, {
          method: "POST",
          family: 4,
          timeout: 15000,
          headers: { "Content-Type": "application/json" },
        }, (response) => {
          let body = ""
          response.setEncoding("utf8")
          response.on("data", (chunk) => { body += chunk })
          response.on("end", () => resolve({ statusCode: response.statusCode, body }))
        })

        request.on("timeout", () => request.destroy(new Error("connection timed out after 15s")))
        request.on("error", reject)
        request.end(JSON.stringify({
          chat_id: chatId.trim(),
          ...(threadId ? { message_thread_id: threadId } : {}),
          text,
          parse_mode: "HTML",
          disable_web_page_preview: true,
          ...(sanitizedMarkup ? { reply_markup: sanitizedMarkup } : {}),
        }))
      })

      if (!response.statusCode || response.statusCode < 200 || response.statusCode >= 300) {
        let description = "Request failed"
        try {
          description = JSON.parse(response.body).description || description
        } catch { }
        errors.push(`Chat ${chatId}: ${description}`)
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      const causeCode =
        err instanceof Error && err.cause && typeof err.cause === "object" && "code" in err.cause
          ? String((err.cause as { code?: unknown }).code)
          : ""
      errors.push(`Chat ${chatId}: ${message}${causeCode ? ` (${causeCode})` : ""}`)
    }
  }

  if (errors.length > 0 && errors.length === validChatIds.length) {
    throw new Error(`Telegram delivery failed: ${errors.join("; ")}`)
  }

  return { success: true }
}

/**
 * Test SMTP Email settings by sending a test message
 */
export async function testSmtpConnection(
  config: SmtpConfig,
  targetEmail?: string
): Promise<{ success: boolean; message: string }> {
  const recipient = targetEmail?.trim() || config.fromAddress?.trim() || config.username?.trim()
  if (!recipient) {
    return { success: false, message: "Please provide a recipient email address to test." }
  }

  try {
    await sendSmtpEmail(config, {
      recipients: [recipient],
      subject: "🧪 [MAAKURA] Test Email Notification",
      htmlBody: `
        <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:500px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:8px;background:#ffffff;">
          <h2 style="margin-top:0;color:#111827;font-size:18px;">✅ SMTP Notification Test</h2>
          <p style="color:#4b5563;font-size:14px;line-height:1.5;">
            This is a test notification from your <strong>MAAKURA</strong> instance. Your SMTP email configuration is functioning properly!
          </p>
          <div style="background:#f3f4f6;padding:12px;border-radius:6px;font-size:12px;color:#374151;margin-top:16px;">
            <div><strong>Host:</strong> ${config.host}:${config.port}</div>
            <div><strong>From:</strong> ${config.fromAddress}</div>
            <div><strong>TLS:</strong> ${config.useTls ? "Enabled" : "Disabled"}</div>
            <div><strong>Sent at:</strong> ${new Date().toLocaleString("en-US", { timeZoneName: "short" })}</div>
          </div>
        </div>
      `,
    })
    return { success: true, message: `Test email successfully sent to ${recipient}!` }
  } catch (err) {
    return { success: false, message: err instanceof Error ? err.message : "Failed to send test email" }
  }
}

/**
 * Test Telegram settings by sending a test message
 */
export async function testTelegramConnection(
  config: TelegramConfig,
  targetChatId?: string
): Promise<{ success: boolean; message: string }> {
  const chatId = targetChatId?.trim() || config.chatId?.trim() || (Array.isArray(config.chatIds) && config.chatIds[0] ? config.chatIds[0].trim() : "")
  if (!chatId) {
    return { success: false, message: "Please provide a Telegram Chat ID to test." }
  }

  try {
    const text = [
      "\ud83d\udd14 <b>MAAKURA Notification Test</b>",
      "",
      "\u2705 Your Telegram bot configuration is working properly!",
      `<b>Chat ID:</b> <code>${chatId}</code>`,
      `<b>Timestamp:</b> <code>${new Date().toLocaleString("en-US", { timeZoneName: "short" })}</code>`,
    ].join("\n")

    await sendTelegramMessage(config, [chatId], text)
    return { success: true, message: `Test message successfully delivered to Telegram chat ${chatId}!` }
  } catch (err) {
    return { success: false, message: err instanceof Error ? err.message : "Failed to send Telegram test message" }
  }
}

