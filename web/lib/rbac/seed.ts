import pg from "pg"

export async function seedRbac(pool: pg.Pool): Promise<void> {
  const client = await pool.connect()
  try {
    // Check if default workspace already exists
    const wsResult = await client.query(`SELECT id FROM workspaces LIMIT 1`)
    if (wsResult.rows.length > 0) return

    // Find the earliest user to make owner
    const usersResult = await client.query(`SELECT id FROM users ORDER BY created_at ASC`)
    if (usersResult.rows.length === 0) return

    const ownerUser = usersResult.rows[0]
    const allUsers = usersResult.rows

    // Create default workspace
    const wsResult2 = await client.query(
      `INSERT INTO workspaces (name, slug, owner_id) VALUES ($1, $2, $3) RETURNING id`,
      ["Default Workspace", "default", ownerUser.id]
    )
    const workspaceId = wsResult2.rows[0].id

    // Add owner to workspace
    await client.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner') ON CONFLICT DO NOTHING`,
      [workspaceId, ownerUser.id]
    )

    // Add other users as developers
    for (const user of allUsers) {
      if (user.id === ownerUser.id) continue
      await client.query(
        `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'developer') ON CONFLICT DO NOTHING`,
        [workspaceId, user.id]
      )
    }

    // Add all users as project_developer for all existing projects
    const projectsResult = await client.query(`SELECT id FROM projects`)
    for (const project of projectsResult.rows) {
      for (const user of allUsers) {
        await client.query(
          `INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, 'project_developer') ON CONFLICT DO NOTHING`,
          [project.id, user.id]
        )
      }
    }

    console.log("[RBAC] Seeded default workspace and memberships")
  } catch (err) {
    console.error("[RBAC] Seed error:", err)
  } finally {
    client.release()
  }
}
