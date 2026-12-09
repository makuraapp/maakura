import { db } from "../lib/prisma"
import { generateDeployToken, hashDeployToken } from "../lib/tokens"
import { DeploymentService } from "../lib/services/deployment-service"

async function runTests() {
  console.log("=== Testing Automatic CI/CD Deployment Integration ===")

  // 1. Create a test project with deploy token
  const projectId = crypto.randomUUID()
  const tokenInfo = generateDeployToken()

  console.log(`[1/5] Creating project ${projectId} with token prefix ${tokenInfo.tokenPrefix}...`)
  await db.sql`
    INSERT INTO projects (
      id, name, description, repository_url, repository_provider, repository_owner, repository_name,
      deploy_token_hash, deploy_token_prefix, deploy_token_created_at, created_at, updated_at
    ) VALUES (
      ${projectId}::uuid,
      'Daraz CI Test Project',
      'Testing GitHub Actions automation',
      'https://github.com/example-org/daraz-crawler',
      'github',
      'example-org',
      'daraz-crawler',
      ${tokenInfo.tokenHash},
      ${tokenInfo.tokenPrefix},
      NOW(),
      NOW(),
      NOW()
    )
  `
  console.log("✓ Project created with hashed deploy token in PostgreSQL")

  // 2. Test token verification
  console.log("[2/5] Verifying token hashing & authentication...")
  const validHash = hashDeployToken(tokenInfo.rawToken)
  const invalidHash = hashDeployToken("invalid_token_xyz")

  if (validHash !== tokenInfo.tokenHash) {
    throw new Error("Token hash verification failed")
  }
  if (invalidHash === tokenInfo.tokenHash) {
    throw new Error("Invalid token falsely matched!")
  }
  console.log("✓ Token authentication and SHA256 hashing verified")

  // 3. Test DeploymentService.create (first time)
  console.log("[3/5] Registering new immutable CI deployment via DeploymentService...")
  const dep1 = await DeploymentService.create({
    projectId,
    image: "ghcr.io/example-org/daraz-crawler:a1b2c3d4",
    imageDigest: "sha256:7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069",
    gitCommit: "a1b2c3d4e5f67890",
    gitBranch: "main",
    metadata: {
      source: "github-actions",
      runner: "ubuntu-latest",
    },
  })

  if (!dep1.isNew) throw new Error("Expected deployment 1 to be new")
  if (dep1.deployment.image !== "ghcr.io/example-org/daraz-crawler:a1b2c3d4") {
    throw new Error("Image mismatch in deployment 1")
  }
  console.log(`✓ Deployment 1 registered with ID: ${dep1.deployment.id}, isNew: ${dep1.isNew}`)

  // 4. Test Idempotent Duplicate Registration
  console.log("[4/5] Testing idempotent registration with same commit & image...")
  const dep2 = await DeploymentService.create({
    projectId,
    image: "ghcr.io/example-org/daraz-crawler:a1b2c3d4",
    imageDigest: "sha256:7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069",
    gitCommit: "a1b2c3d4e5f67890",
    gitBranch: "main",
  })

  if (dep2.isNew) throw new Error("Expected deployment 2 to be detected as existing duplicate")
  if (dep2.deployment.id !== dep1.deployment.id) {
    throw new Error("Expected duplicate deployment to return identical deployment ID")
  }
  console.log(`✓ Duplicate push handled idempotently (isNew: false, id: ${dep2.deployment.id})`)

  // 5. Clean up
  console.log("[5/5] Cleaning up test project...")
  await db.sql`DELETE FROM projects WHERE id = ${projectId}::uuid`
  console.log("✓ Cleanup complete")

  console.log("\n=======================================================")
  console.log("✅ ALL CI/CD DEPLOYMENT INTEGRATION TESTS PASSED!")
  console.log("=======================================================\n")
  process.exit(0)
}

runTests().catch((err) => {
  console.error("Test failed:", err)
  process.exit(1)
})
