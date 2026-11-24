#!/usr/bin/env node

/**
 * Maakura Model Context Protocol (MCP) Stdio Server
 *
 * Connects AI agents (Claude Desktop, Cursor, Goose, Claude Code, Windsurf)
 * to Maakura via stdio line-delimited JSON-RPC 2.0.
 *
 * Setup:
 *   export MAAKURA_URL="https://maakura.aakashdhakal.com.np"
 *   export MAAKURA_API_KEY="mk_live_..."
 *   node scripts/mcp-server.js
 */

const readline = require("readline")

const MAAKURA_URL = (process.env.MAAKURA_URL || "http://localhost:3000").replace(/\/$/, "")
const MAAKURA_API_KEY = (process.env.MAAKURA_API_KEY || "").trim()

if (!MAAKURA_API_KEY) {
  process.stderr.write("[Maakura MCP] Warning: MAAKURA_API_KEY is not set. Requests may fail with 401 Unauthorized.\n")
}

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false,
})

rl.on("line", async (line) => {
  const trimmed = line.trim()
  if (!trimmed) return

  try {
    const request = JSON.parse(trimmed)

    // Send HTTP POST to Maakura MCP API endpoint
    const res = await fetch(`${MAAKURA_URL}/api/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        ...(MAAKURA_API_KEY ? { "Authorization": `Bearer ${MAAKURA_API_KEY}` } : {}),
      },
      body: JSON.stringify(request),
    })

    if (res.status === 204) {
      // Notification without response
      return
    }

    if (!res.ok) {
      const errText = await res.text()
      const errorResponse = {
        jsonrpc: "2.0",
        id: request.id ?? null,
        error: {
          code: res.status === 401 ? -32000 : -32603,
          message: `Maakura server error (${res.status}): ${errText}`,
        },
      }
      process.stdout.write(JSON.stringify(errorResponse) + "\n")
      return
    }

    const responseData = await res.json()
    process.stdout.write(JSON.stringify(responseData) + "\n")
  } catch (err) {
    process.stderr.write(`[Maakura MCP Error] ${err.message}\n`)
    const errorResponse = {
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32700,
        message: `Stdio processing error: ${err.message}`,
      },
    }
    process.stdout.write(JSON.stringify(errorResponse) + "\n")
  }
})
