import type { ExportFormat } from "../types"
import { CsvExporter } from "./csv"
import { JsonExporter } from "./json"
import { JsonlExporter } from "./jsonl"

export interface Exporter {
  format: ExportFormat
  initialize(): Promise<void>
  writeBatch(items: Record<string, any>[]): Promise<void>
  finalize(): Promise<{ filePath: string; fileSize: number; itemCount: number }>
  abort(): Promise<void>
}

export function createExporter(format: ExportFormat, outputPath: string): Exporter {
  switch (format) {
    case "csv": return new CsvExporter(outputPath)
    case "json": return new JsonExporter(outputPath)
    case "jsonl": return new JsonlExporter(outputPath)
    default: throw new Error(`Unsupported export format: ${format}`)
  }
}

export { CsvExporter } from "./csv"
export { JsonExporter } from "./json"
export { JsonlExporter } from "./jsonl"
