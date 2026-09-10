import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { mkdtemp, readFile, rm } from "fs/promises"
import { join } from "path"
import { tmpdir } from "os"
import { CsvExporter } from "../exporters/csv"

describe("CsvExporter", () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "export-test-"))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("writes header row from first batch columns", async () => {
    const exporter = new CsvExporter(join(dir, "test.csv"))
    await exporter.initialize()

    await exporter.writeBatch([{ name: "Alice", age: 30 }])
    const result = await exporter.finalize()

    const content = await readFile(join(dir, "test.csv"), "utf-8")
    expect(content).toContain("age")
    expect(content).toContain("name")
    expect(result.itemCount).toBe(1)
  })

  it("escapes commas, quotes, and newlines", async () => {
    const exporter = new CsvExporter(join(dir, "test.csv"))
    await exporter.initialize()

    await exporter.writeBatch([
      { field: "has, comma" },
      { field: 'has "quote"' },
      { field: "has\nnewline" },
    ])
    await exporter.finalize()

    const content = await readFile(join(dir, "test.csv"), "utf-8")
    expect(content).toContain('"has, comma"')
    expect(content).toContain('"has ""quote"""')
    expect(content).toContain('"has\nnewline"')
  })

  it("flattens nested objects", async () => {
    const exporter = new CsvExporter(join(dir, "test.csv"))
    await exporter.initialize()

    await exporter.writeBatch([{ user: { name: "Bob" }, id: 1 }])
    await exporter.finalize()

    const content = await readFile(join(dir, "test.csv"), "utf-8")
    expect(content).toContain("user.name")
    expect(content).toContain("id")
  })

  it("writes empty file when no items provided", async () => {
    const exporter = new CsvExporter(join(dir, "test.csv"))
    await exporter.initialize()
    await exporter.writeBatch([])
    const result = await exporter.finalize()
    expect(result.itemCount).toBe(0)
  })

  it("counts items across multiple batches", async () => {
    const exporter = new CsvExporter(join(dir, "test.csv"))
    await exporter.initialize()

    await exporter.writeBatch([{ a: 1 }, { a: 2 }])
    await exporter.writeBatch([{ a: 3 }])
    const result = await exporter.finalize()

    expect(result.itemCount).toBe(3)
  })

  it("abort removes the file", async () => {
    const exporter = new CsvExporter(join(dir, "test.csv"))
    await exporter.initialize()
    await exporter.writeBatch([{ a: 1 }])
    await exporter.abort()

    await expect(readFile(join(dir, "test.csv"))).rejects.toThrow()
  })
})
