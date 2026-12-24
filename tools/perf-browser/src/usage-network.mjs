import { actionStats } from './report.mjs'
import { FAILURE_KINDS, NETWORK_OUTCOMES, USAGE_TRAFFIC_CLASSES } from './network.mjs'

// A closed measurement window is separate from the business-task report.
// Browser timing includes routing and transfer; it is not server-handler time.
export function summarizeUsageNetwork(evidence) {
  const { records, dropped, unfinished, overlap, preWindowDropped, limit, windowStartedAt, windowEndedAt, scopeActiveAtClose } = evidence
  const stats = rows => ({
    ...actionStats(rows.map(row => ({ elapsedMs: row.elapsedMs, status: row.outcome === '2xx' ? 'PASS' : 'FAIL' }))),
    outcomes: Object.fromEntries(NETWORK_OUTCOMES.map(outcome => [outcome, rows.filter(row => row.outcome === outcome).length])),
    failureKinds: Object.fromEntries(FAILURE_KINDS.map(kind => [kind, rows.filter(row => row.failureKind === kind).length])),
  })
  const summary = stats(records)
  const validWindow = windowStartedAt !== null && windowEndedAt !== null && windowStartedAt <= windowEndedAt &&
    records.every(row => windowStartedAt <= row.startedAt && row.startedAt <= row.endedAt && row.endedAt <= windowEndedAt)
  const validAttribution = records.every(row => USAGE_TRAFFIC_CLASSES.includes(row.trafficClass) &&
    (row.trafficClass === 'unattributed' ? row.worker === undefined && row.logicalIndex === undefined :
      Number.isInteger(row.worker) && row.worker >= 1 && row.worker <= 5 &&
      Number.isInteger(row.logicalIndex) && row.logicalIndex >= 1 && row.logicalIndex <= 300))
  const complete = validWindow && validAttribution && scopeActiveAtClose === false && records.length > 0 &&
    dropped === 0 && unfinished === 0 && overlap === 0 && preWindowDropped === 0 && summary.outcomes.unknown === 0
  const groups = new Map()
  for (const row of records) {
    const key = row.method + ' ' + row.group
    if (!groups.has(key)) {
      groups.set(key, [])
    }
    groups.get(key).push(row)
  }
  return {
    kind: 'usage-network', status: complete ? 'COMPLETE' : records.length ? 'PARTIAL' : 'UNAVAILABLE',
    windowStartedAt, windowEndedAt, limit, dropped, unfinished, overlap, preWindowDropped, scopeActiveAtClose,
    observedStarts: records.length + dropped + unfinished,
    summary, byOperation: Object.fromEntries([...groups].sort(([a], [b]) => a.localeCompare(b)).map(([key, rows]) => [key, stats(rows)])),
    byTrafficClass: Object.fromEntries(USAGE_TRAFFIC_CLASSES.map(kind => {
      const rows = records.filter(row => row.trafficClass === kind)
      const keys = [...new Set(rows.map(row => row.method + ' ' + row.group))].sort()
      return [kind, { ...stats(rows), byOperation: Object.fromEntries(keys.map(key =>
        [key, stats(rows.filter(row => row.method + ' ' + row.group === key))])) }]
    })),
    records,
  }
}
