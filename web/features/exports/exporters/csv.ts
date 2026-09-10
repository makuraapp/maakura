import { open, stat, unlink } from "fs/promises"
import { mkdir } from "fs/promises"
import { dirname } from "path"
import type { Exporter } from "./index"

function escapeCSV(value: any): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "object") {
    const str = JSON.stringify(value)
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return '"' + str.replace(/"/g, '""') + '"'
    }
    return str
  }
  const str = String(value)
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return '"' + str.replace(/"/g, '""') + '"'
  }
  return str
}

function flattenObject(obj: Record<string, any>, prefix = ""): Record<string, any> {
  const result: Record<string, any> = {}
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      Object.assign(result, flattenObject(value, fullKey))
    } else if (Array.isArray(value)) {
      result[fullKey] = JSON.stringify(value)
    } else {
      result[fullKey] = value
    }
  }
  return result
}

export class CsvExporter implements Exporter {
  format = "csv" as const
  private filePath: string
  private handle: Awaited<ReturnType<typeof open>> | null = null
  private columns: string[] = []
  private itemCount = 0
  private headerWritten = false

  constructor(outputPath: string) {
    this.filePath = outputPath
  }

  async initialize(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
    this.handle = await open(this.filePath, "w")
  }

  async writeBatch(items: Record<string, any>[]): Promise<void> {
    if (!this.handle) throw new Error("Exporter not initialized")

    if (!this.headerWritten && items.length > 0) {
      const allKeys = new Set<string>()
      for (const item of items) {
        const flat = flattenObject(item)
        for (const key of Object.keys(flat)) {
          allKeys.add(key)
        }
      }
      this.columns = Array.from(allKeys)
      await this.handle.write(this.columns.map(escapeCSV).join(",") + "\n")
      this.headerWritten = true
    }

    for (const item of items) {
      const flat = flattenObject(item)
      const row = this.columns.map((col) => escapeCSV(flat[col]))
      await this.handle.write(row.join(",") + "\n")
      this.itemCount++
    }
  }

  async finalize(): Promise<{ filePath: string; fileSize: number; itemCount: number }> {
    if (!this.handle) throw new Error("Exporter not initialized")
    if (!this.headerWritten) {
      await this.handle.write("\n")
    }
    await this.handle.close()
    const stats = await stat(this.filePath)
    return { filePath: this.filePath, fileSize: stats.size, itemCount: this.itemCount }
  }

  async abort(): Promise<void> {
    if (this.handle) {
      try { await this.handle.close() } catch {}
      this.handle = null
    }
    try { await unlink(this.filePath) } catch {}
  }
}
