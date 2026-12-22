// One read-only preflight request, outside the measured workload.
const MAX_BYTES = 4096
const VERSION = /^(?:dev|v-trial-[0-9]{8}-[0-9]{2}|v[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9})$/
const REVISION = /^(?:unknown|[0-9a-f]{40})$/
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/
const GO = /^go[0-9]{1,3}\.[0-9]{1,3}(?:\.[0-9]{1,4})?(?:(?:rc|beta)[0-9]{1,3})?$/
const SYSTEMS = new Set(['aix', 'android', 'darwin', 'dragonfly', 'freebsd', 'illumos', 'ios', 'js', 'linux',
  'netbsd', 'openbsd', 'plan9', 'solaris', 'wasip1', 'windows'])
const ARCHES = new Set(['386', 'amd64', 'arm', 'arm64', 'loong64', 'mips', 'mipsle', 'mips64', 'mips64le',
  'ppc64', 'ppc64le', 'riscv64', 's390x', 'wasm'])

function validatedInfo(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('INVALID')
  }
  const { version, gitCommit, startedAt, uptimeSeconds, goVersion, os, arch } = value
  if (typeof version !== 'string' || !VERSION.test(version) ||
      typeof gitCommit !== 'string' || !REVISION.test(gitCommit) ||
      typeof startedAt !== 'string' || !UTC.test(startedAt) || !Number.isFinite(Date.parse(startedAt)) ||
      typeof uptimeSeconds !== 'number' || !Number.isFinite(uptimeSeconds) || uptimeSeconds < 0 ||
      typeof goVersion !== 'string' || !GO.test(goVersion) || !SYSTEMS.has(os) || !ARCHES.has(arch)) {
    throw new Error('INVALID')
  }
  // Never persist the raw response, unknown fields, headers or URL.
  return { version, gitCommit, startedAt, uptimeSeconds, goVersion, os, arch }
}

async function boundedInfo(response) {
  if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    throw new Error('INVALID')
  }
  const reader = response.body?.getReader()
  if (!reader) {
    throw new Error('INVALID')
  }
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      size += value.byteLength
      if (size > MAX_BYTES) {
        throw new Error('INVALID')
      }
      chunks.push(Buffer.from(value))
    }
    return validatedInfo(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))))
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function collectTargetInfo(config, { signal, fetcher = fetch } = {}) {
  const record = (status, reason, info = null) => ({
    schemaVersion: 1, capturedAt: new Date().toISOString(), status, reason, info,
  })
  if (signal?.aborted) {
    return record('SKIPPED', 'CANCELLED')
  }
  const timeout = AbortSignal.timeout(Math.min(config.timeoutMs, 5000))
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout
  let response
  try {
    response = await fetcher(new URL('/info', config.origin), {
      method: 'GET', redirect: 'manual', credentials: 'omit', cache: 'no-store',
      headers: { Accept: 'application/json' }, signal: requestSignal,
    })
    if (response.status === 404) {
      return record('UNAVAILABLE', 'NOT_FOUND')
    }
    if (response.status === 403 || response.status === 401) {
      return record('UNAVAILABLE', 'ACCESS_DENIED')
    }
    if (response.status >= 300 && response.status < 400) {
      return record('UNAVAILABLE', 'REDIRECT')
    }
    if (response.status !== 200) {
      return record('UNAVAILABLE', 'HTTP_ERROR')
    }
    const info = await boundedInfo(response)
    return record(info.gitCommit === 'unknown' ? 'PARTIAL' : 'COMPLETE',
      info.gitCommit === 'unknown' ? 'UNKNOWN_REVISION' : 'OK', info)
  } catch {
    if (signal?.aborted) {
      return record('SKIPPED', 'CANCELLED')
    }
    if (timeout.aborted) {
      return record('UNAVAILABLE', 'TIMEOUT')
    }
    return record('UNAVAILABLE', response ? 'INVALID_RESPONSE' : 'REQUEST_FAILED')
  } finally {
    if (response?.body && !response.body.locked) {
      await response.body.cancel().catch(() => {})
    }
  }
}
