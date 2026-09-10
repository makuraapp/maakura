import pg from "pg"
import { ensureDatabaseSchema, ensureWorkspace } from "./schema-init"

// Create connection pool using DATABASE_URL
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || "postgresql://platform:platform@192.168.1.66:5432/platform?schema=public&sslmode=disable",
})

export async function query<T = any>(text: string, params: any[] = []): Promise<T[]> {
  try {
    await ensureDatabaseSchema(pool)
  } catch (err) {
    console.warn("[DB] Schema ensure warning:", err)
  }

  await ensureWorkspace(pool)

  const client = await pool.connect()
  try {
    const res = await client.query(text, params)
    return res.rows
  } finally {
    client.release()
  }
}

export async function sql<T = any>(
  strings: TemplateStringsArray,
  ...values: any[]
): Promise<T[]> {
  let text = strings[0]
  const params: any[] = []
  for (let i = 0; i < values.length; i++) {
    params.push(values[i])
    text += `$${params.length}` + strings[i + 1]
  }
  return query<T>(text, params)
}

export const db = Object.assign(sql, {
  sql,
  query,
  pool,
})

export default db
