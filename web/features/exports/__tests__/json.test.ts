import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { mkdtemp, readFile, rm } from "fs/promises"
import { join } from "path"
import { tmpdir } from "os"
import { JsonExporter } from "../exporters/json"

describe("JsonExporter", () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "export-test-"))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("writes valid JSON array", async () => {
    const exporter = new JsonExporter(join(dir, "test.json"))
    await exporter.initialize()

    await exporter.writeBatch([{ name: "Alice" }, { name: "Bob" }])
    const result = await exporter.finalize()

    expect(result.itemCount).toBe(2)
    const content = await readFile(join(dir, "test.json"), "utf-8")
    const parsed = JSON.parse(content)
    expect(parsed).toEqual([{ name: "Alice" }, { name: "Bob" }])
  })

  it("writes empty array when no items", async () => {
    const exporter = new JsonExporter(join(dir, "test.json"))
    await exporter.initialize()
    await exporter.writeBatch([])
    const result = await exporter.finalize()

    expect(result.itemCount).toBe(0)
    const content = await readFile(join(dir, "test.json"), "utf-8")
    const parsed = JSON.parse(content)
    expect(parsed).toEqual([])
  })

  it("handles deeply nested objects", async () => {
    const exporter = new JsonExporter(join(dir, "test.json"))
    await exporter.initialize()

    await exporter.writeBatch([{ level1: { level2: { level3: "deep" } } }])
    await exporter.finalize()

    const content = await readFile(join(dir, "test.json"), "utf-8")
    const parsed = JSON.parse(content)
    expect(parsed[0].level1.level2.level3).toBe("deep")
  })

  it("abort removes the file", async () => {
    const exporter = new JsonExporter(join(dir, "test.json"))
    await exporter.initialize()
    await exporter.writeBatch([{ a: 1 }])
    await exporter.abort()

    await expect(readFile(join(dir, "test.json"))).rejects.toThrow()
  })
})
