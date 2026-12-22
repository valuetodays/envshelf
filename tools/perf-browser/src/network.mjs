import { performance } from 'node:perf_hooks'

export const NETWORK_LIMIT = 512
export const NETWORK_GROUPS = ['auth', 'projects', 'environments', 'variables', 'compare', 'import', 'export', 'tokens', 'activity', 'other']
export const NETWORK_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'OTHER']
export const NETWORK_OUTCOMES = ['1xx', '2xx', '3xx', '4xx', '5xx', 'unknown', 'failed']

export const FAILURE_KINDS = ['aborted', 'timeout', 'dns', 'connection', 'tls', 'other']

function failureKind(request) {
  const code = request.failure()?.errorText
  if (code === 'net::ERR_ABORTED') {
    return 'aborted'
  }
  if (code === 'net::ERR_TIMED_OUT' || code === 'net::ERR_CONNECTION_TIMED_OUT') {
    return 'timeout'
  }
  if (code === 'net::ERR_NAME_NOT_RESOLVED' || code?.startsWith('net::ERR_DNS_')) {
    return 'dns'
  }
  if (code?.startsWith('net::ERR_CONNECTION_') || code === 'net::ERR_INTERNET_DISCONNECTED') {
    return 'connection'
  }
  if (code?.startsWith('net::ERR_CERT_') || code?.startsWith('net::ERR_SSL_')) {
    return 'tls'
  }
  return 'other'
}

export function classifyRequest(raw, method, origin) {
  let url
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.origin !== origin || !url.pathname.startsWith('/api/v1/')) {
    return null
  }
  const path = url.pathname.slice(8)
  const head = path.split('/')[0]
  const group = /^folders\/\d+\/compare$/.test(path) ? 'compare' :
    /^collections\/\d+\/import\//.test(path) ? 'import' :
    /^collections\/\d+\/export$/.test(path) ? 'export' :
    /^collections\/\d+\/variables(?:\/|$)/.test(path) ? 'variables' :
    /^folders\/\d+\/collections(?:\/|$)/.test(path) ? 'environments' :
    ({ auth: 'auth', folders: 'projects', collections: 'environments', variables: 'variables',
      tokens: 'tokens', activity: 'activity', 'activity-log': 'activity' })[head]
  return { group: NETWORK_GROUPS.includes(group) ? group : 'other',
    method: NETWORK_METHODS.includes(method) ? method : 'OTHER' }
}

// Observer timings include browser/driver routing and response transfer, not
// just wire latency. No new HTTP requests, response body reads or route changes.
export function observeNetwork(context, origin, { now = () => performance.now(), utc = () => new Date().toISOString() } = {}) {
  const pending = new Map()
  const records = []
  let dropped = 0
  const start = request => {
    const kind = classifyRequest(request.url(), request.method(), origin)
    if (!kind) {
      return
    }
    if (records.length + pending.size >= NETWORK_LIMIT) {
      dropped += 1
      return
    }
    pending.set(request, { ...kind, startedAt: utc(), started: now(), outcome: 'unknown' })
  }
  const response = res => {
    const entry = pending.get(res.request())
    if (entry) {
      const statusCode = res.status()
      if (Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599) {
        entry.statusCode = statusCode
        entry.outcome = Math.floor(statusCode / 100) + 'xx'
      }
    }
  }
  const end = (request, failed) => {
    const entry = pending.get(request)
    if (!entry) {
      return
    }
    pending.delete(request)
    const { started, ...record } = entry
    if (failed) {
      record.failureKind = failureKind(request)
    }
    records.push({ ...record, outcome: failed ? 'failed' : record.outcome,
      endedAt: utc(), elapsedMs: Math.max(0, Math.round(now() - started)) })
  }
  const finished = request => end(request, false)
  const failed = request => end(request, true)
  context.on('request', start)
  context.on('response', response)
  context.on('requestfinished', finished)
  context.on('requestfailed', failed)
  return () => {
    context.off('request', start)
    context.off('response', response)
    context.off('requestfinished', finished)
    context.off('requestfailed', failed)
    const unfinished = pending.size
    pending.clear()
    return { records, dropped, unfinished }
  }
}
