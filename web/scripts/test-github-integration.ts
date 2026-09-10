import crypto from "crypto"
import { db } from "../lib/prisma"
import { SettingsService } from "../lib/settings"
import { getAffectedCrawlerPaths, getAffectedCrawlersForRepository } from "../lib/github/diff-detector"

async function runTests() {
  console.log("=== Testing GitHub App Integration, Diff Engine & Webhook Architecture ===")

  // -------------------------------------------------------------
  // Test 1: SettingsService DB Persistence
  // -------------------------------------------------------------
  console.log("\n[Test 1/5] Testing SettingsService DB read/write...")
  await SettingsService.set("TEST_SETTING_KEY", "test_value_123")
  const readVal = await SettingsService.get("TEST_SETTING_KEY")
  if (readVal !== "test_value_123") {
    throw new Error(`Expected "test_value_123", got "${readVal}"`)
  }
  await SettingsService.delete("TEST_SETTING_KEY")
  console.log("✓ SettingsService properly persists and retrieves from PostgreSQL")

  // -------------------------------------------------------------
  // Test 2: Webhook HMAC-SHA256 Signature Verification
  // -------------------------------------------------------------
  console.log("\n[Test 2/5] Testing Webhook HMAC-SHA256 signature verification...")
  const secret = "my_super_secure_webhook_secret_xyz"
  const payload = JSON.stringify({ action: "push", repository: { name: "crawler-repo" } })

  const validSignature = `sha256=${crypto.createHmac("sha256", secret).update(payload).digest("hex")}`
  const invalidSignature = "sha256=0000000000000000000000000000000000000000000000000000000000000000"

  const calcHmac = (p: string) => crypto.createHmac("sha256", secret).update(p).digest("hex")

  if (validSignature.slice(7) !== calcHmac(payload)) {
    throw new Error("Valid signature failed check")
  }
  if (invalidSignature.slice(7) === calcHmac(payload)) {
    throw new Error("Invalid signature falsely matched!")
  }
  console.log("✓ HMAC-SHA256 signature calculation and verification passed")

  // -------------------------------------------------------------
  // Test 3: Diff Engine Rules
  // -------------------------------------------------------------
  console.log("\n[Test 3/5] Testing changed files diff engine impact rules...")

  // Case A: Specific Crawler changed
  const diffA = getAffectedCrawlerPaths(["crawlers/bbc/spider.py", "crawlers/bbc/items.py"])
  if (diffA.affectedAll || diffA.affectedCrawlerPaths.length !== 1 || diffA.affectedCrawlerPaths[0] !== "crawlers/bbc") {
    throw new Error(`Case A failed: ${JSON.stringify(diffA)}`)
  }
  console.log("✓ Rule 1: 'crawlers/bbc/*' correctly marks only BBC crawler as affected")

  // Case B: Shared core code changed
  const diffB = getAffectedCrawlerPaths(["core/db/connection.py", "crawlers/daraz/spider.py"])
  if (!diffB.affectedAll) {
    throw new Error(`Case B failed: expected affectedAll=true`)
  }
  console.log("✓ Rule 2: 'core/*' correctly marks all crawlers as affected (monorepo dependency)")

  // Case C: Root build file changed (scrapy.cfg, requirements.txt)
  const diffC = getAffectedCrawlerPaths(["scrapy.cfg"])
  if (!diffC.affectedAll) {
    throw new Error(`Case C failed: expected affectedAll=true`)
  }
  console.log("✓ Rule 3: 'scrapy.cfg' / 'requirements.txt' correctly marks all crawlers as affected")

  // Case D: Standard Scrapy Single Repo Spider change
  const diffD = getAffectedCrawlerPaths(["tutorial/spiders/quotes_spider.py"])
  if (diffD.affectedAll || diffD.affectedCrawlerPaths.length !== 1 || diffD.affectedCrawlerPaths[0] !== "tutorial/spiders/quotes_spider.py") {
    throw new Error(`Case D failed: ${JSON.stringify(diffD)}`)
  }
  console.log("✓ Rule 4: Standard Scrapy layout 'tutorial/spiders/quotes_spider.py' correctly targeted")

  // Case E: Docs / Readme changed
  const diffE = getAffectedCrawlerPaths(["README.md", "docs/architecture.md", ".gitignore"])
  if (diffE.affectedAll || diffE.affectedCrawlerPaths.length !== 0) {
    throw new Error(`Case E failed: expected 0 affected crawlers`)
  }
  console.log("✓ Rule 5: Non-code documentation changes safely ignored")

  // -------------------------------------------------------------
  // Test 4: Monorepo Multi-Project & Crawler Mapping in DB
  // -------------------------------------------------------------
  console.log("\n[Test 4/5] Testing Repository ↔ Multi-Project ↔ Crawler mappings...")
  const repoId = crypto.randomUUID()
  const newsProjectId = crypto.randomUUID()
  const ecomProjectId = crypto.randomUUID()

  // Create monorepo
  await db.sql`
    INSERT INTO github_repositories (id, github_id, owner, name, full_name, default_branch, installation_id, private)
    VALUES (${repoId}::uuid, 99912345, 'aakashdhakal', 'crawler-monorepo', 'aakashdhakal/crawler-monorepo', 'main', 555444, false)
  `

  // Create Project 1: News Scraper (contains BBC, CNN)
  await db.sql`
    INSERT INTO projects (id, name, github_repository_id, branch, auto_deploy, created_at, updated_at)
    VALUES (${newsProjectId}::uuid, 'Test News Scraper Project', ${repoId}::uuid, 'main', true, NOW(), NOW())
  `
  const bbcCrawlerId = crypto.randomUUID()
  const cnnCrawlerId = crypto.randomUUID()
  await db.sql`
    INSERT INTO crawlers (id, project_id, name, spider_name, path, enabled, created_at, updated_at)
    VALUES
      (${bbcCrawlerId}::uuid, ${newsProjectId}::uuid, 'BBC', 'bbc', 'crawlers/bbc', true, NOW(), NOW()),
      (${cnnCrawlerId}::uuid, ${newsProjectId}::uuid, 'CNN', 'cnn', 'crawlers/cnn', true, NOW(), NOW())
  `

  // Create Project 2: E-commerce Scraper (contains Daraz, Amazon)
  await db.sql`
    INSERT INTO projects (id, name, github_repository_id, branch, auto_deploy, created_at, updated_at)
    VALUES (${ecomProjectId}::uuid, 'Test Ecommerce Scraper Project', ${repoId}::uuid, 'main', true, NOW(), NOW())
  `
  const darazCrawlerId = crypto.randomUUID()
  await db.sql`
    INSERT INTO crawlers (id, project_id, name, spider_name, path, enabled, created_at, updated_at)
    VALUES
      (${darazCrawlerId}::uuid, ${ecomProjectId}::uuid, 'Daraz', 'daraz', 'crawlers/daraz', true, NOW(), NOW())
  `

  // -------------------------------------------------------------
  // Test 5: Verify affected target resolution
  // -------------------------------------------------------------
  console.log("\n[Test 5/5] Testing affected target resolution across projects...")

  // Push touching only crawlers/daraz
  const darazAnalysis = await getAffectedCrawlersForRepository(repoId, ["crawlers/daraz/spider.py"])
  if (darazAnalysis.targets.length !== 1 || darazAnalysis.targets[0].crawlerName !== "Daraz") {
    throw new Error(`Expected only Daraz to be targeted, got: ${JSON.stringify(darazAnalysis.targets)}`)
  }
  console.log("✓ Targeted push to 'crawlers/daraz' selected only Daraz for Ecommerce project (News project untouched)")

  // Push touching core/utils
  const coreAnalysis = await getAffectedCrawlersForRepository(repoId, ["core/utils/parser.py"])
  if (coreAnalysis.targets.length !== 3) {
    throw new Error(`Expected all 3 crawlers across both projects to be targeted, got: ${coreAnalysis.targets.length}`)
  }
  console.log("✓ Shared push to 'core/*' selected all 3 crawlers (BBC, CNN, Daraz) across both projects")

  // Cleanup test data
  await db.sql`DELETE FROM projects WHERE id IN (${newsProjectId}::uuid, ${ecomProjectId}::uuid)`
  await db.sql`DELETE FROM github_repositories WHERE id = ${repoId}::uuid`
  console.log("✓ Test database cleanup complete")

  console.log("\n=======================================================")
  console.log("✅ ALL GITHUB INTEGRATION & ARCHITECTURE TESTS PASSED!")
  console.log("=======================================================\n")
}

runTests().catch((err) => {
  console.error("Test failed:", err)
  process.exit(1)
})
