import { open, stat, unlink } from "fs/promises"
import { mkdir } from "fs/promises"
import { dirname } from "path"
import type { Exporter } from "./index"

export class JsonExporter implements Exporter {
  format = "json" as const
  private filePath: string
  private handle: Awaited<ReturnType<typeof open>> | null = null
  private itemCount = 0

  constructor(outputPath: string) {
    this.filePath = outputPath
  }

  async initialize(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
    this.handle = await open(this.filePath, "w")
    await this.handle.write("[\n")
  }

  async writeBatch(items: Record<string, any>[]): Promise<void> {
    if (!this.handle) throw new Error("Exporter not initialized")
    for (const item of items) {
      const prefix = this.itemCount > 0 ? ",\n" : ""
      await this.handle.write(prefix + JSON.stringify(item, null, 2))
      this.itemCount++
    }
  }

  async finalize(): Promise<{ filePath: string; fileSize: number; itemCount: number }> {
    if (!this.handle) throw new Error("Exporter not initialized")
    await this.handle.write("\n]\n")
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
