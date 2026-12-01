import "dotenv/config"
import { db } from "../lib/prisma"
import { ensureDatabaseSchema } from "../lib/schema-init"

async function runMigrate() {
  console.log("=== Initializing & Migrating MAAKURA PostgreSQL Database ===")
  try {
    await ensureDatabaseSchema(db.pool)
    console.log("✓ All database tables, extensions, constraints, and indexes are in place.")
    console.log("✓ Database setup completed successfully.")
    process.exit(0)
  } catch (err) {
    console.error("✗ Database migration failed:", err)
    process.exit(1)
  }
}

runMigrate()
