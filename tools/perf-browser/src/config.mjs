// The probe never supplies a default target or accepts any credentials.
export class ProbeError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

export function parseConfig(args, env = {}) {
  let target = env.ENVSHELF_PERF_TARGET
  let channel
  let headless = true
  let timeoutMs = 15000
  const seen = new Set()
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index]
    if (!['--target', '--headed', '--channel', '--timeout-ms'].includes(flag) || seen.has(flag)) {
      throw new ProbeError('INVALID_ARGUMENT')
    }
    seen.add(flag)
    if (flag === '--headed') {
      headless = false
      continue
    }
    const value = args[++index]
    if (!value || value.startsWith('--')) {
      throw new ProbeError('MISSING_ARGUMENT')
    }
    if (flag === '--target') {
      target = value
    } else if (flag === '--channel') {
      if (value !== 'chrome') {
        throw new ProbeError('INVALID_CHANNEL')
      }
      channel = value
    } else {
      if (!/^\d+$/.test(value) || Number(value) < 1000 || Number(value) > 60000) {
        throw new ProbeError('INVALID_TIMEOUT')
      }
      timeoutMs = Number(value)
    }
  }
  if (!target) {
    throw new ProbeError('TARGET_REQUIRED')
  }
  // Only a deployed root origin is supported; no credentials, query, or fragment.
  if (typeof target !== 'string' || target.includes('@') || !/^https?:\/\/[^/?#\\\s]+\/?$/i.test(target)) {
    throw new ProbeError('INVALID_TARGET')
  }
  let url
  try {
    url = new URL(target)
  } catch {
    throw new ProbeError('INVALID_TARGET')
  }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new ProbeError('INVALID_TARGET')
  }
  return Object.freeze({ target: url.origin + '/', origin: url.origin, channel, headless, timeoutMs })
}
