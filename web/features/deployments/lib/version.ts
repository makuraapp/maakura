/**
 * Formats a deployment sequence number (1-indexed, per spider) as a
 * user-facing version label: 1→v0.1, 9→v0.9, 10→v1.0, 11→v1.1, 20→v2.0.
 */
export function formatDeploymentVersion(seq: number): string {
  const major = Math.floor(seq / 10)
  const minor = seq % 10
  return `v${major}.${minor}`
}
