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
