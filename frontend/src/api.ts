export interface User {
  id: number
  username: string
  enabled: boolean
}

export async function request<T = void>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await fetch('/api/v1/' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  })
  if (response.status === 204) {
    return undefined as T
  }
  const data = await response.json()
  if (!response.ok) {
    throw new Error(data.code)
  }
  return data
}

export interface ExportProblem {
  key?: string
  code: string
}

export class ExportFailure extends Error {
  constructor(code: string, readonly details: ExportProblem[] = []) {
    super(code)
  }
}

export async function exportCollection(id: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new ExportFailure('invalid_input')
  }
  const response = await fetch('/api/v1/collections/' + id + '/export', {
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) {
    const failure = await response.json()
    const details: ExportProblem[] = []
    if (failure.code === 'export_incompatible' && Array.isArray(failure.details)) {
      for (const item of failure.details) {
        if (item && typeof item.code === 'string' && /^[A-Z_]{1,40}$/.test(item.code)) {
          const key = typeof item.key === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(item.key) ? item.key : undefined
          details.push({ key, code: item.code })
        }
      }
    }
    throw new ExportFailure(typeof failure.code === 'string' ? failure.code : 'internal_error', details)
  }
  if (response.headers.get('Content-Type') !== 'text/plain; charset=utf-8') {
    throw new ExportFailure('internal_error')
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  const length = response.headers.get('Content-Length')
  if (length !== null && String(bytes.byteLength) !== length) {
    throw new ExportFailure('internal_error')
  }
  return bytes
}
