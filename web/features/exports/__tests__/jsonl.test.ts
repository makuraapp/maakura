import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { mkdtemp, readFile, rm } from "fs/promises"
import { join } from "path"
import { tmpdir } from "os"
import { JsonlExporter } from "../exporters/jsonl"

describe("JsonlExporter", () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "export-test-"))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("writes one JSON object per line", async () => {
    const exporter = new JsonlExporter(join(dir, "test.jsonl"))
    await exporter.initialize()

    await exporter.writeBatch([{ name: "Alice" }, { name: "Bob" }])
    const result = await exporter.finalize()

    expect(result.itemCount).toBe(2)
    const content = await readFile(join(dir, "test.jsonl"), "utf-8")
    const lines = content.trim().split("\n")
    expect(lines).toHaveLength(2)
    expect(JSON.parse(lines[0])).toEqual({ name: "Alice" })
    expect(JSON.parse(lines[1])).toEqual({ name: "Bob" })
  })

  it("writes empty file when no items", async () => {
    const exporter = new JsonlExporter(join(dir, "test.jsonl"))
    await exporter.initialize()
    await exporter.writeBatch([])
    const result = await exporter.finalize()

    expect(result.itemCount).toBe(0)
    const content = await readFile(join(dir, "test.jsonl"), "utf-8")
    expect(content).toBe("")
  })

  it("handles items with special characters", async () => {
    const exporter = new JsonlExporter(join(dir, "test.jsonl"))
    await exporter.initialize()

    await exporter.writeBatch([{ text: 'has "quotes" and\nnewlines' }])
    await exporter.finalize()

    const content = await readFile(join(dir, "test.jsonl"), "utf-8")
    const parsed = JSON.parse(content.trim())
    expect(parsed.text).toBe('has "quotes" and\nnewlines')
  })

  it("abort removes the file", async () => {
    const exporter = new JsonlExporter(join(dir, "test.jsonl"))
    await exporter.initialize()
    await exporter.writeBatch([{ a: 1 }])
    await exporter.abort()

    await expect(readFile(join(dir, "test.jsonl"))).rejects.toThrow()
  })
})
