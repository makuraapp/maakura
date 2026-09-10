import { db } from "../lib/prisma"

async function initUsersTable() {
  console.log("Ensuring users table exists...")
  await db.sql`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255) UNIQUE NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      role VARCHAR(50) NOT NULL DEFAULT 'member',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `
  const countRes = await db.sql<{ count: string }>`SELECT COUNT(*) as count FROM users`
  console.log(`✓ Users table ready. Total users in database: ${countRes[0].count}`)
  process.exit(0)
}

initUsersTable().catch((err) => {
  console.error("Failed to initialize users table:", err)
  process.exit(1)
})
