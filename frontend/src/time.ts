// Display persisted instants explicitly in UTC. Custom local input is separate.
export function formatUtc(value: string | number, fallback: string): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) {
    return fallback
  }
  return date.toISOString().replace('T', ' ').replace('Z', ' UTC')
}
