import pg from "pg"
import { ensureDatabaseSchema, ensureWorkspace, isDbReady } from "./schema-init"

const globalForDb = globalThis as unknown as {
  __maakuraPgPool?: pg.Pool
}

// Reuse a single connection pool across Next.js route chunks & HMR reloads
const pool =
  globalForDb.__maakuraPgPool ??
  new pg.Pool({
    connectionString:
      process.env.DATABASE_URL ||
      "postgresql://platform:platform@192.168.1.66:5432/platform?schema=public&sslmode=disable",
    max: Number(process.env.PG_POOL_MAX || 20),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  })

globalForDb.__maakuraPgPool = pool

export async function query<T = any>(text: string, params: any[] = []): Promise<T[]> {
  if (!isDbReady()) {
    try {
      await ensureDatabaseSchema(pool)
    } catch (err) {
      console.warn("[DB] Schema ensure warning:", err)
    }

    await ensureWorkspace(pool)
  }

  const res = await pool.query(text, params)
  return res.rows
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
