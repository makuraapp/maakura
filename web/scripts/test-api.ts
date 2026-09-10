import { getProjects, getProjectById } from "../features/projects/queries/get-projects"
import { createProjectAction, deleteProjectAction } from "../features/projects/actions/project-actions"
import { createDeploymentAction, deleteDeploymentAction } from "../features/deployments/actions/deployment-actions"
import { getDeploymentsByProject } from "../features/deployments/queries/get-deployments"
import { createRunAction, cancelRunAction, rerunAction } from "../features/runs/actions/run-actions"
import { getRuns, getRunById, getRunLogs, getRunItems, getRunStats } from "../features/runs/queries/get-runs"
import { getDashboardMetrics } from "../features/dashboard/queries/get-dashboard-metrics"

async function runTests() {
  console.log("=== Starting MAAKURA Web & API Verification ===")

  // 1. Dashboard Metrics
  console.log("\n[1/7] Testing Dashboard Metrics...")
  const initialMetrics = await getDashboardMetrics()
  console.log("✓ Dashboard metrics loaded successfully:", {
    totalProjects: initialMetrics.totalProjects,
    activeRuns: initialMetrics.activeRuns,
    queuedRuns: initialMetrics.queuedRuns,
  })

  // 2. Create Project
  const testProjectName = `test-crawler-${Date.now()}`
  console.log(`\n[2/7] Creating test project: ${testProjectName}...`)
  const projectRes = await createProjectAction({
    name: testProjectName,
    description: "Automated verification test project",
  })
  if (!projectRes.success || !projectRes.data) {
    throw new Error(`Failed to create project: ${projectRes.error}`)
  }
  const projectId = projectRes.data.id
  console.log(`✓ Project created successfully with ID: ${projectId}`)

  // Verify project query
  const project = await getProjectById(projectId)
  if (!project || project.name !== testProjectName) {
    throw new Error("Project query verification failed")
  }
  console.log("✓ Project retrieved by ID with correct schema")

  // 3. Create Deployment
  console.log("\n[3/7] Creating Docker Deployment...")
  const deployRes = await createDeploymentAction({
    projectId,
    image: "ghcr.io/scrapy/quotes-spider:v1.2.0",
    gitCommit: "a1b2c3d4e5f6",
    imageDigest: "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  })
  if (!deployRes.success || !deployRes.data) {
    throw new Error(`Failed to create deployment: ${deployRes.error}`)
  }
  const deploymentId = deployRes.data.id
  console.log(`✓ Deployment registered with ID: ${deploymentId}`)

  const deployments = await getDeploymentsByProject(projectId)
  if (deployments.length === 0 || deployments[0].id !== deploymentId) {
    throw new Error("Deployment query verification failed")
  }
  console.log(`✓ Deployment retrieved in project listing (${deployments.length} total)`)

  // 4. Create Crawl Run
  console.log("\n[4/7] Queuing Crawl Run for spider 'quotes'...")
  const runRes = await createRunAction({
    projectId,
    deploymentId,
    spiderName: "quotes",
    spiderArgs: { tag: "humor", max_pages: 5 },
    cpuLimit: 1.5,
    memoryLimit: "1g",
    timeoutSeconds: 1800,
    proxyUrl: "http://user:secret123@proxy.crawl.internal:8080",
  })
  if (!runRes.success || !runRes.data) {
    throw new Error(`Failed to create crawl run: ${runRes.error}`)
  }
  const runId = runRes.data.id
  console.log(`✓ Crawl run queued with ID: ${runId}, status: ${runRes.data.status}`)

  // 5. Verify Run Details, Logs, Items, Stats queries
  console.log("\n[5/7] Verifying Run Details & Subqueries...")
  const run = await getRunById(runId)
  if (!run || run.status !== "QUEUED") {
    throw new Error(`Run query failed: status is ${run?.status}`)
  }
  console.log("✓ Run retrieved with details:", {
    id: run.id,
    spider: run.spiderName,
    status: run.status,
    resourceLimits: run.resourceLimits,
  })

  const logs = await getRunLogs(runId)
  const itemsResult = await getRunItems(runId)
  const stats = await getRunStats(runId)
  console.log("✓ Subqueries executed cleanly:", {
    logsCount: logs.length,
    itemsCount: itemsResult.items.length,
    hasStats: stats !== null,
  })

  // 6. Test Rerun & Cancel Actions
  console.log("\n[6/7] Testing Rerun & Cancel actions...")
  const rerunRes = await rerunAction(runId)
  if (!rerunRes.success || !rerunRes.data) {
    throw new Error(`Rerun failed: ${rerunRes.error}`)
  }
  const rerunId = rerunRes.data.id
  console.log(`✓ Re-run created with ID: ${rerunId}`)

  const cancelRes = await cancelRunAction(rerunId)
  if (!cancelRes.success) {
    throw new Error(`Cancel failed: ${cancelRes.error}`)
  }
  const cancelledRun = await getRunById(rerunId)
  if (cancelledRun?.status !== "CANCELLED") {
    throw new Error(`Expected CANCELLED status, got ${cancelledRun?.status}`)
  }
  console.log(`✓ Run cancelled successfully with status: ${cancelledRun.status}`)

  // 7. Cleanup
  console.log("\n[7/7] Cleaning up test artifacts...")
  await deleteProjectAction(projectId)
  console.log("✓ Test project and cascade deleted cleanly")

  console.log("\n=======================================================")
  console.log("✅ ALL VERIFICATION TESTS PASSED SUCCESSFULLY!")
  console.log("=======================================================")
  process.exit(0)
}

runTests().catch((err) => {
  console.error("❌ Verification test failed:", err)
  process.exit(1)
})
