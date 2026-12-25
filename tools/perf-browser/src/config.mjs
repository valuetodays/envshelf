// No default target or credentials are embedded.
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

// Credentials are accepted only from the driver environment, not CLI arguments.
export function parseSessionConfig(args, env = {}) {
  const config = parseConfig(args, env)
  const username = env.ENVSHELF_PERF_USERNAME
  const password = env.ENVSHELF_PERF_PASSWORD
  if (typeof username !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$/.test(username)) {
    throw new ProbeError('USERNAME_REQUIRED_OR_INVALID')
  }
  if (typeof password !== 'string' || !password.trim() || Buffer.byteLength(password, 'utf8') > 72 ||
      [...password].length < 12 || /[\u0000-\u001f\u007f-\u009f]/u.test(password)) {
    throw new ProbeError('PASSWORD_REQUIRED_OR_INVALID')
  }
  const url = new URL(config.target)
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      env.ENVSHELF_PERF_ALLOW_HTTP !== 'true') {
    throw new ProbeError('HTTP_CREDENTIALS_REQUIRE_OPT_IN')
  }
  // Keep credentials out of ordinary config serialization and object enumeration.
  return Object.freeze(Object.defineProperties({ ...config }, {
    username: { value: username },
    password: { value: password },
  }))
}

// Snapshot only known session fields, preserving credential redaction even for
// callers supplying mutable objects. Object spread alone drops parsed secrets.
export function pinSessionConfig(config) {
  const { target, origin, channel, headless, timeoutMs, username, password } = config
  return Object.freeze(Object.defineProperties({ target, origin, channel, headless, timeoutMs }, {
    username: { value: username },
    password: { value: password },
  }))
}
